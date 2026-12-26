"""
Generates the female Body ("Warrior"), the game's default character: "The Sellsword", a tough, wry veteran with a battle-worn round
shield strapped on her left shoulder, a wolf's pelt over both and a thick blond braid, in rust leather and a Team-coloured gambeson.

    python art/build_female.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('female')
add = M.add
drape = bc.drape_weights
UP = (0, 0, 1)

# ---- colours (sRGB)
RUST, RUST_LIGHT, RUST_DARK = 0x84503a, 0xa9704f, 0x482a20
HIDE, HIDE_DARK, HIDE_LIGHT = 0x574437, 0x2e241f, 0x86694f
TROUSERS = 0x4d4846
STEEL, STEEL_DARK = 0x9ba0a6, 0x3b3d42
BRASS, BRASS_LIGHT = 0xb48a45, 0xf0d28a
WOLF, WOLF_DARK, WOLF_LIGHT = 0x83786c, 0x3d3630, 0xcfc3b0
BLOND = (0xc79a58, 0x7b5228, 0xf3d798)
SKIN = 0xdcb092
CREAM, SLATE, WOOD = 0xc9bc9c, 0x4d545c, 0x7a5a3e


def steel(p, P, N, rust=0.10):
    return metal(p, P, N, 0.85, rust=rust).put(sm(0.5, 1.2, noise(P, 45) + 0.4 * noise(P, 160)), 0x54555a, 0.30)


def iron(shape, P, N):
    return steel(Paint(shape, 0x777b81), P, N, 0.25)


def brass(shape, P, N):
    return metal(Paint(shape, BRASS), P, N, 0.9, dents=0.6).put(sm(0.2, 1.0, noise(P, 60)), 0x5c4020, 0.35)


# ================================================================ trunk: a fitted cuirass of rust leather
TRUNK = profile([  # z: half width, half depth, y of the middle
    (1.02, 0.156, 0.110, 0.0), (1.07, 0.140, 0.102, 0.0), (1.13, 0.118, 0.090, 0.0), (1.18, 0.117, 0.089, 0.0), (1.27, 0.133, 0.097, 0.0),
    (1.39, 0.160, 0.110, 0.0), (1.48, 0.166, 0.092, 0.004), (1.545, 0.130, 0.064, 0.008), (1.575, 0.055, 0.050, 0.008), (1.60, 0.030, 0.034, 0.006)])
Z0, Z1 = 1.035, 1.60


def seams(t, z):
    """Distance (m, about) to the cuirass's shaping seams: down the front and a curve from each armhole to the waist."""
    a = np.abs(t)
    return np.minimum(a * 0.10, np.abs(a - 0.62 - 0.55 * sm(1.36, 1.50, z) + 0.12 * sm(1.25, 1.10, z)) * 0.12)


def strap_off(t, z):
    """How far off the middle of the shield's strap, from her left shoulder down to her right side (m)."""
    x = np.sin(t) * 0.145
    return np.where(np.cos(t) > -0.1, (x * 0.80 - (z - 1.345) * 0.62), 9.0)


def trunk(u, v, fine, out=0.0):
    z = Z0 + v * (Z1 - Z0)
    t = turn(u)
    rx, ry, y0 = TRUNK(z)
    front = sm(0.0, 0.7, np.cos(t))
    d = 0.031 * front * gauss(np.abs(t) - 0.56, 0.36) * gauss(z - 1.385, 0.062) + 0.012 * front * gauss(t, 0.35) * gauss(z - 1.385, 0.07)
    if fine:
        s, o = seams(t, z), np.abs(strap_off(t, z))
        d = d - 0.004 * gauss(s, 0.004) + 0.003 * gauss(s - 0.010, 0.006)
        d = d + 0.0045 * gauss(z - 1.17, 0.045) * noise2(t * 5, z * 42, 3) + 0.006 * sm(0.030, 0.025, o)
        d = d + 0.004 * sm(1.045, 1.035, np.abs(z - 1.2) + 0.9)
    return ring(t, rx + d + out, ry + d + out, y0, z)


def paint_trunk(u, v, P, N):
    t, z = turn(u), P[..., 2]
    p = Paint(u.shape, RUST)
    p.put(sm(0.15, 0.9, N[..., 2] + 0.35 * gauss(np.abs(t) - 0.55, 0.3) * gauss(z - 1.40, 0.05)), RUST_LIGHT, 0.65)
    p.put(sm(1.30, 1.12, z), RUST_DARK, 0.35)
    leather(p, P, 0.9)
    s = seams(t, z)
    p.put(gauss(s, 0.0035), RUST_DARK, 0.95).put(stitches(z / 0.017, s - 0.010, 0.0017), 0xd2a878, 0.85)
    # A tooled band under the bust line's edge, at the neck.
    w = (z - 1.462) / 0.050
    p.put((w > -0.1) & (w < 1.1), RUST_DARK, 0.8).put((w > 0) & (w < 1) & knot(u * 22, w), 0xb98560, 0.9)
    # Cuts from old fights, one of them sewn up.
    for x0, z0, lean, length in ((-0.055, 1.235, 0.5, 0.030), (0.062, 1.215, -0.8, 0.024), (0.035, 1.275, -0.7, 0.018)):
        along, off = (z - z0) * 0.9 + (P[..., 0] - x0) * lean * 0.5, (P[..., 0] - x0) - (z - z0) * lean
        cut = (P[..., 1] < 0) & (np.abs(along) < length)
        p.put(cut * gauss(off, 0.0022), 0x2c1812, 0.95).put(cut * gauss(off - 0.004, 0.0020), 0xd19a72, 0.7)
        if x0 < 0:
            p.put(cut & (np.abs(off) < 0.009) & ((along / 0.010) % 1 < 0.3), 0xe0c69a, 0.9)
    # The shield's strap.
    o = strap_off(t, z)
    p.put(gauss(np.abs(o) - 0.031, 0.006), 0x28160f, 0.75)
    b = leather(Paint(u.shape, HIDE), P)
    b.put(np.abs(np.abs(o) - 0.022) < 0.0016, HIDE_LIGHT, 0.8).put(np.abs(o) > 0.0255, HIDE_DARK, 0.7)
    run = P[..., 0] * 0.62 + z * 0.80
    hole = np.hypot(o, ((run / 0.030) % 1 - 0.5) * 0.030)
    p.put(np.abs(o) < 0.028, b.c).put((np.abs(o) < 0.02) & (hole < 0.0042), BRASS_LIGHT).put((np.abs(o) < 0.02) & (np.abs(hole - 0.0055) < 0.0013), HIDE_DARK, 0.8)
    return p.put(z > 1.535, cloth(Paint(u.shape, 0xcbbd9f), P, 0.1).c).put(z > 1.572, SKIN).put(np.abs(z - 1.535) < 0.003, RUST_DARK, 0.8).c


TV = (np.array([1.035, 1.09, 1.14, 1.20, 1.28, 1.335, 1.385, 1.43, 1.49, 1.55, 1.60]) - Z0) / (Z1 - Z0)
add('trunk', trunk, 22, TV, (410, 250), paint_trunk, drape)


def quilt(across):
    """Padding sewn into channels: (crown 0..1, distance from the seam in channels)."""
    k = np.abs(across - np.round(across))
    return np.sqrt(np.clip(k * 2, 0, 1)), k


def team_cloth(p, P, hem=0.0):
    cloth(p, P, 0.07)
    p.put(sm(0.45, 1.1, noise(P, 12) + 0.4 * noise(P, 60)), 0x8f8f8f, 0.40)
    return p


def back_panel(u, v, fine):
    """The gambeson showing down her back, where the cuirass is laced over it."""
    z = 1.095 + v * 0.42
    half = 0.70 + 0.35 * v
    P = trunk((((u - 0.5) * 2 * half) / (2 * PI)) % 1.0, (z - Z0) / (Z1 - Z0), False, 0.013)
    if fine:
        P[..., 1] += 0.007 * quilt(u * 8)[0] + 0.002 * noise(P, 60)
    return P


def paint_back(u, v, P, N):
    crown, k = quilt(u * 8)
    p = Paint(u.shape, 0xd8d8d8).put(gauss(k, 0.10), 0x6e6e6e, 0.75)
    e = np.minimum(u, 1 - u)
    p.put(e < 0.06, 0x505050).put(np.abs(e - 0.075) < 0.012, TEAM_LIGHT, 0.7)
    return team_cloth(p, P).c


add('panel', back_panel, 8, 5, (170, 170), paint_back, drape, closed=False, team=True, axis=lambda P: np.array([0, 0, 1.3]))

# ================================================================ the skirts of the gambeson (Team colour), split over each thigh
COAT = profile([(0.36, 0.275, 0.262, 0.034), (0.56, 0.244, 0.220, 0.020), (0.74, 0.220, 0.182, 0.010), (0.95, 0.190, 0.140, 0.0), (1.05, 0.162, 0.118, 0.0), (1.12, 0.132, 0.102, 0.0)])


class Skirt:
    def __init__(self, mid, top, low, foot, folds, point, channels, seed):
        self.__dict__.update(locals())

    def at(self, u, v):
        z = 1.100 - v * (1.100 - self.foot)
        half = self.top + (self.low - self.top) * v ** 0.8
        return z, half

    def __call__(self, u, v, fine):
        z, half = self.at(u, v)
        a = u * 2 - 1
        rx, ry, y0 = COAT(z)
        d = 0.030 * v * np.cos(2 * PI * self.folds * u + self.seed)
        d = d + 0.018 * v ** 2 * np.abs(a) ** 4  # the split edges turn out a little
        if fine:
            d = d + 0.008 * quilt(u * self.channels)[0] * sm(0.0, 0.2, v) + 0.006 * noise2(a * 5, v * 6, self.seed + 3) * v
        rag = 0.016 * noise2(a * 6, 1.0, self.seed + 7)
        return ring(self.mid + a * half, rx + d, ry + d, y0, z + v ** 3 * (self.point * np.abs(a) ** 1.3 + rag))

    def paint(self, u, v, P, N):
        z, half = self.at(u, v)
        a = u * 2 - 1
        crown, k = quilt(u * self.channels)
        p = Paint(u.shape, 0xd6d6d6)
        p.put(sm(0.0, -1.0, np.cos(2 * PI * self.folds * u + self.seed)) * v, 0x8a8a8a, 0.45)
        p.put(gauss(k, 0.075), 0x6a6a6a, 0.75).put(stitches(v * 34, k - 0.0, 0.035, 0.5), 0xf0f0f0, 0.45)
        cross = np.abs(((v * 5.0) % 1) - 0.5) < 0.012
        p.put(cross & (v < 0.8), 0x7a7a7a, 0.6)
        side, low = (1 - np.abs(a)) * half * COAT(z)[0], (1 - v) * (1.100 - self.foot)
        off = np.minimum(side, low)
        band = (off > 0.010) & (off < 0.054)
        along = np.where(side < low, z / 0.080, a * half * COAT(z)[0] / 0.080)
        p.put(off < 0.064, TEAM_DARK).put(band & knot(along, (off - 0.010) / 0.044), TEAM_LIGHT, 0.95)
        p.put((np.abs(off - 0.061) < 0.0030) | (off < 0.007), 0xe4e4e4, 0.85)
        team_cloth(p, P)
        # A patch sewn on behind, and mud at the hem.
        if self.seed > 2:
            q = np.maximum(np.abs(P[..., 0] + 0.085 + 0.1 * (z - 0.66)), np.abs(z - 0.66 + 0.1 * P[..., 0]))
            p.put((q < 0.043) & (P[..., 1] > 0), 0x9c9c9c, 0.85).put((np.abs(q - 0.040) < 0.003) & ((P[..., 0] * 70 + z * 70) % 1 < 0.55) & (P[..., 1] > 0), 0xffffff, 0.9)
        p.put(sm(0.24, 0.0, low + 0.06 * noise(P, 14)), 0x6d6258, 0.45)
        return p.c


SKIRT_V = [0, 0.10, 0.27, 0.46, 0.65, 0.84, 1.0]
FRONT = Skirt(0, 0.86, 0.50, 0.42, 1.0, 0.12, 8, PI)
BACK = Skirt(PI, 2.36, 1.80, 0.33, 4.0, 0.16, 22, 3.6)
add('skirt_front', FRONT, 10, SKIRT_V, (190, 270), FRONT.paint, drape, closed=False, team=True, axis=lambda P: np.array([0, 0, 0.8]))
add('skirt_back', BACK, 22, SKIRT_V, (430, 290), BACK.paint, drape, closed=False, team=True, axis=lambda P: np.array([0, 0, 0.8]))

# ================================================================ belt, buckle, pouch, purse


def belt_mid(t):
    return 1.092 - 0.012 * np.sin(t) - 0.006 * np.cos(t)


def belt(u, v, fine):
    t = turn(u)
    k = np.interp(v, [0, 0.12, 0.88, 1.0], [-0.030, -0.034, 0.034, 0.030])
    z = belt_mid(t) + k
    rx, ry, y0 = COAT(np.minimum(z, 1.12))
    o = np.interp(v, [0, 0.12, 0.88, 1.0], [0.004, 0.018, 0.018, -0.010]) + 0.004 * (k > 0) + 0.012 * sm(1.10, 1.13, z)
    k = v == 1.0  # its upper edge closes on the cuirass
    tx, ty, _ = TRUNK(z)
    return ring(t, np.where(k, tx - 0.004, rx + o), np.where(k, ty - 0.004, ry + o), y0, z)


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, HIDE), P)
    w = (v - 0.24) / 0.52
    p.put((w > 0) & (w < 1), HIDE_DARK, 0.65).put((w > 0) & (w < 1) & knot(u * 17, w), HIDE_LIGHT, 0.9)
    p.put((np.abs(v - 0.17) < 0.02) | (np.abs(v - 0.83) < 0.02), 0xa88762, 0.65)
    return p.put((v < 0.08) | (v > 0.94), HIDE_DARK, 0.8).c


add('belt', belt, 20, [0, 0.12, 0.88, 1.0], (380, 52), paint_belt, drape)


def buckle(u, v, fine):
    """A round buckle of brass: a thick ring, dished in the middle."""
    a = turn(u)
    r = np.interp(v, [0, 0.25, 0.5, 0.7, 1.0], [0.044, 0.048, 0.038, 0.029, 0.0])
    h = np.interp(v, [0, 0.25, 0.5, 0.7, 1.0], [0.012, -0.006, -0.013, -0.004, -0.006])
    return xyz(r * np.sin(a), -0.140 + h, 1.088 + r * np.cos(a))


def paint_buckle(u, v, P, N):
    p = brass(u.shape, P, N)
    p.put((v < 0.62) & (np.abs((u * 12) % 1 - 0.5) < 0.10), 0x5a3d1c, 0.8).put((v > 0.3) & (v < 0.55) & (np.abs((u * 12) % 1 - 0.5) > 0.3), BRASS_LIGHT, 0.5)
    p.put(v > 0.68, HIDE_DARK).put((np.abs(P[..., 0]) < 0.0055) & (P[..., 2] < 1.112) & (v > 0.5), BRASS_LIGHT)
    return p.c


add('buckle', buckle, 12, [0, 0.25, 0.5, 0.7, 1.0], (80, 60), paint_buckle, drape, axis=lambda P: np.array([0, 0.1, 1.088]))


def paint_tongue(u, v, P, N):
    p = leather(Paint(u.shape, HIDE), P)
    p.put(np.minimum(u, 1 - u) < 0.12, HIDE_DARK, 0.7).put(v > 0.86, brass(u.shape, P, N).c)
    return p.put((np.hypot((u - 0.5) * 0.03, ((v * 7) % 1 - 0.5) * 0.035) < 0.004) & (v > 0.2) & (v < 0.8), 0x120d0a).c


# The belt's long end, looped down in front of her right thigh.
add('tongue', patch([[(-0.062, -0.146, 1.110), (-0.046, -0.152, 1.110), (-0.030, -0.146, 1.110)],
                     [(-0.066, -0.164, 1.03), (-0.050, -0.171, 1.03), (-0.034, -0.168, 1.03)],
                     [(-0.074, -0.184, 0.95), (-0.057, -0.193, 0.95), (-0.040, -0.190, 0.95)],
                     [(-0.078, -0.208, 0.855), (-0.062, -0.215, 0.840), (-0.046, -0.211, 0.855)]]), 2, 5, (30, 90), paint_tongue, drape, closed=False, axis=lambda P: np.array([0, 0.2, 0.95]))


def hung(x, z):
    """Hanging whole from the belt: all of it goes as the cloth does at one point."""
    w = drape(Vector((x, -0.1, z)))
    return lambda p: w


def paint_pouch(u, v, P, N):
    z = P[..., 2]
    p = leather(Paint(u.shape, 0x6b4a35), P)
    x = (P[..., 0] + 0.178) / 0.05
    flap = 0.998 + 0.018 * x ** 2
    p.put(z > flap, 0x85603f, 0.75).put(np.abs(z - flap) < 0.003, 0x20140e, 0.9)
    knob = np.hypot(P[..., 0] + 0.176, z - 1.008)
    return p.put((knob < 0.009) & (P[..., 1] < 0), BRASS_LIGHT).put((np.abs(knob - 0.0105) < 0.002) & (P[..., 1] < 0), 0x20140e, 0.8).c


add('pouch', slab((-0.178, -0.072, 1.005), (0.050, 0.034, 0.056), 3.5, tilt=-0.95), 10, SLAB_V, (130, 110), paint_pouch, hung(-0.150, 1.03))


def purse(u, v, fine):
    z, r = np.interp(v, [0, 0.12, 0.24, 0.45, 0.72, 0.92, 1], [1.075, 1.050, 1.036, 1.005, 0.968, 0.946, 0.942]), np.interp(v, [0, 0.12, 0.24, 0.45, 0.72, 0.92, 1], [0.010, 0.022, 0.012, 0.030, 0.041, 0.026, 0.0])
    a = u * 2 * PI
    r = r * (1 + 0.06 * np.cos(4 * a) + (0.07 * noise2(np.cos(a) * 4 + 9, np.sin(a) * 4 + z * 60, 3) if fine else 0))
    return xyz(0.178 + r * np.cos(a) + 0.32 * (1.05 - z), -0.078 + r * np.sin(a) - 0.15 * (1.05 - z), z)


def paint_purse(u, v, P, N):
    p = leather(Paint(u.shape, 0xa08058), P)
    p.put(sm(0.3, 1.0, np.cos(4 * u * 2 * PI)) * sm(0.55, 0.2, v), 0x553d26, 0.6)
    return p.put(np.abs(v - 0.24) < 0.045, RUST_DARK).put(np.abs(v - 0.24) < 0.018, BRASS).c


add('purse', purse, 8, [0, 0.12, 0.24, 0.45, 0.72, 0.92, 1], (64, 70), paint_purse, hung(0.150, 1.03))

# ================================================================ legs: dark trousers, tall boots, steel knees and greaves


def paint_leg(u, v, P, N):
    z = P[..., 2]
    p = cloth(Paint(u.shape, TROUSERS), P, 0.08)
    p.put(sm(0.2, 1.0, noise2(u * 7, z * 26, 4)), 0x2f2b2c, 0.5)
    b = leather(Paint(u.shape, HIDE), P)
    b.put(np.abs(z - 0.452) < 0.020, HIDE_LIGHT, 0.55).put(np.abs(z - 0.428) < 0.004, HIDE_DARK, 0.9)
    for s in (0.40, 0.205):  # the greaves' straps
        b.put(np.abs(z - s) < 0.013, HIDE_DARK).put(np.abs(z - s) < 0.009, HIDE_LIGHT, 0.7).put((np.abs(z - s) < 0.016) & (np.abs((u + 0.25) % 1 - 0.5) < 0.04), BRASS)
    p.put(z < 0.472, b.c).mul(1 - 0.15 * sm(0.55, 0.85, z))
    return dirt(p, P, 0.26).c


def leg(u, v, fine):
    P = LEG(u, v, fine)
    if fine:
        out = P - xyz(0.1, 0.003, P[..., 2])
        P = P + out * (0.07 * noise2(np.cos(u * 2 * PI) * 2 + 5, P[..., 2] * 24 + np.sin(u * 2 * PI), 6))[..., None]
    return P


LEG = tube([(0.094, 0, 0.98), (0.1, -0.002, 0.78), (0.1, -0.002, 0.60), (0.1, 0.002, 0.48), (0.1, 0.012, 0.345), (0.1, 0.007, 0.205), (0.1, 0.003, 0.055)],
           [(0.082, 0.088), (0.074, 0.082), (0.062, 0.067), (0.066, 0.068), (0.060, 0.070), (0.046, 0.054), (0.046, 0.057)], (0, 1, 0))
add('leg', leg, 10, [0, 0.22, 0.42, 0.55, 0.70, 0.86, 1.0], (130, 230), paint_leg, bc.leg_weights, mirror=True, ao=0.4)


def paint_foot(u, v, P, N):
    p = leather(Paint(u.shape, HIDE), P)
    p.put(N[..., 2] > 0.5, HIDE_LIGHT, 0.35).put(P[..., 2] < 0.016, 0x1c1613)
    p.put(np.abs(P[..., 1] + 0.145) < 0.004, HIDE_DARK, 0.9)
    y = P[..., 1]
    p.put((np.abs(y + 0.045) < 0.013) & (P[..., 2] > 0.02), HIDE_DARK).put((np.abs(y + 0.045) < 0.008) & (P[..., 2] > 0.02), 0x977455, 0.9)
    return dirt(p, P, 0.10).c


M.feet(paint_foot, width=0.90, length=1.06, height=0.98, curl=0.008, size=(90, 84))


def greave(u, v, fine):
    """A keeled plate round the shin, its top and foot turned out."""
    z = 0.505 - v * 0.395
    a = (u * 2 - 1) * np.interp(v, [0, 0.3, 1], [1.55, 1.75, 1.35])
    rx, front = np.interp(v, [0, 0.06, 0.35, 0.8, 0.94, 1], [0.082, 0.077, 0.077, 0.055, 0.058, 0.066]), np.interp(v, [0, 0.06, 0.35, 0.8, 0.94, 1], [0.098, 0.090, 0.088, 0.068, 0.072, 0.082])
    keel = 0.012 * np.exp(-np.abs(a) / 0.22)
    if fine:
        keel = keel + 0.004 * gauss(np.abs(a) - 0.95, 0.06) + 0.0025 * noise2(a * 3, z * 24, 8)
    y0 = np.interp(z, [0.07, 0.18, 0.35, 0.48], [0.004, 0.008, 0.014, 0.004])
    return ring(a, rx + 0.3 * keel, front + keel, y0, z + 0.030 * np.cos(a) * sm(0.2, 0.0, v)) + [0.1, 0, 0]


def paint_greave(u, v, P, N):
    a = (u * 2 - 1) * 1.6
    p = steel(Paint(u.shape, STEEL), P, N, 0.16)
    p.put(gauss(a, 0.05), 0xe2e4e4, 0.55).put(np.abs(np.abs(a) - 0.95) < 0.05, STEEL_DARK, 0.5)
    e = np.minimum(np.minimum(v, 1 - v) * 0.395, np.minimum(u, 1 - u) * 0.20)
    p.put(np.abs(e - 0.014) < 0.0022, STEEL_DARK, 0.85).put(e < 0.010, 0xd6d8d6, 0.45)
    p.put(np.hypot(np.abs(a) * 0.075 - 0.095, ((v * 4) % 1 - 0.5) * 0.10) < 0.005, BRASS_LIGHT)
    p.put(stitches(P[..., 2] * 7 + 0.3 * a, a * 0.08 - 0.03 - 0.4 * (P[..., 2] - 0.33), 0.0016, 0.35), 0x4b4d52, 0.8)  # scratches
    return dirt(p, P, 0.20).c


SHIN = lambda p: {'shin_L': 1.0}
add('greave', greave, [0, 0.14, 0.32, 0.5, 0.68, 0.86, 1.0], [0, 0.08, 0.38, 0.70, 0.93, 1.0], (130, 200), paint_greave, SHIN, closed=False, mirror=True, axis=lambda P: np.array([0.1, 0.06, 0.3]))


def knee(u, v, fine):
    """A cupped knee with a fan at its outer side."""
    a = (u * 2 - 1) * 1.75
    w = np.sin(PI * np.clip(0.10 + 0.80 * v, 0, 1)) ** 0.6
    z = 0.632 - v * 0.150
    r = 0.074 + 0.024 * w
    keel = 0.014 * np.exp(-np.abs(a) / 0.25) * w
    fan = 0.024 * sm(0.8, 1.6, a)
    return ring(a, r + fan, r + 0.012 + keel, 0.0, z + (z - 0.555) * (0.30 * gauss(a, 0.5) + 0.45 * sm(0.9, 1.7, a))) + [0.1, 0, 0]


def paint_knee(u, v, P, N):
    a = (u * 2 - 1) * 1.75
    p = steel(Paint(u.shape, STEEL), P, N, 0.16)
    e = np.minimum(np.minimum(v, 1 - v) * 0.16, np.minimum(u, 1 - u) * 0.28)
    p.put(np.abs(e - 0.012) < 0.0024, STEEL_DARK, 0.85).put(e < 0.008, 0xdadcda, 0.5)
    rays = np.abs(((np.arctan2(v - 0.5, a - 0.55) * 3.2) % 1) - 0.5) < 0.09
    p.put(rays & (a > 0.85) & (e > 0.016), STEEL_DARK, 0.6)
    return p.put(gauss(a, 0.05), 0xe8eaea, 0.6).c


add('knee', knee, 8, 4, (110, 70), paint_knee, lambda p: {'shin_L': 0.75, 'thigh_L': 0.25}, closed=False, mirror=True, axis=lambda P: np.array([0.1, 0.05, 0.555]))

# ================================================================ arms: quilted sleeves (Team colour)
SLEEVE = profile([  # x: half depth, half height, z of its middle
    (0.10, 0.050, 0.050, 1.500), (0.17, 0.066, 0.066, 1.508), (0.25, 0.072, 0.069, 1.514), (0.36, 0.064, 0.060, 1.518), (0.46, 0.054, 0.052, 1.520), (0.525, 0.056, 0.054, 1.520), (0.545, 0.042, 0.042, 1.520)])


def sleeve(u, v, fine):
    x = 0.10 + v * 0.445
    a = u * 2 * PI
    hy, hz, cz = SLEEVE(x)
    d = -0.0045 * gauss((x - 0.30) / 0.075 - np.round((x - 0.30) / 0.075), 0.16) * (x > 0.2) * (x < 0.48)
    if fine:
        d = d + 0.007 * quilt(u * 9)[0] * sm(0.54, 0.51, x) + 0.004 * noise2(np.cos(a) * 3, x * 26 + np.sin(a) * 2, 5)
    return xyz(x, (hy + d) * np.cos(a), cz + (hz + d) * np.sin(a))


def paint_sleeve(u, v, P, N):
    x = P[..., 0]
    crown, k = quilt(u * 9)
    p = Paint(u.shape, 0xd8d8d8).put(gauss(k, 0.09), 0x6a6a6a, 0.75)
    r = (x - 0.30) / 0.075
    p.put(gauss(r - np.round(r), 0.045) * (x > 0.2) * (x < 0.48), 0x727272, 0.65)
    p.put(x > 0.488, TEAM_DARK).put((x > 0.493) & (x < 0.530) & knot(u * 5, (x - 0.493) / 0.037), TEAM_LIGHT, 0.95)
    return team_cloth(p, P).c


add('sleeve', sleeve, 11, (np.array([0.10, 0.17, 0.25, 0.36, 0.46, 0.525, 0.545]) - 0.10) / 0.445, (190, 180), paint_sleeve, arm_weights, mirror=True, team=True)


def flip(fn):
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1.0, 1, 1])


def right_weights(w):
    def out(p):
        q = p.copy()
        q.x = -q.x
        return {(n[:-2] + '_R' if n.endswith('_L') else n): x for n, x in w(q).items()}
    return out


def glove(u, v, fine):
    """Her left arm: a long glove with a wide cuff folded back."""
    x, r = np.interp(v, [0, 0.10, 0.34, 0.36, 0.65, 1.0], [0.535, 0.510, 0.605, 0.600, 0.690, 0.790]), np.interp(v, [0, 0.10, 0.34, 0.36, 0.65, 1.0], [0.046, 0.064, 0.053, 0.043, 0.036, 0.030])
    a = u * 2 * PI
    if fine:
        r = r + 0.0035 * noise2(np.cos(a) * 2.5, x * 55 + np.sin(a) * 2, 8) * (v > 0.36)
    return xyz(x - 0.016 * np.sin(a) * (v < 0.2), r * np.cos(a), 1.521 + r * np.sin(a))


def paint_glove(u, v, P, N):
    p = leather(Paint(u.shape, 0x6e543f), P)
    p.put(v < 0.35, 0x8a6a4c, 0.8).put(np.abs(v - 0.35) < 0.012, HIDE_DARK, 0.9)
    p.put((v > 0.11) & (v < 0.33), HIDE_DARK, 0.35).put((v > 0.13) & (v < 0.30) & vine(u * 8, (v - 0.13) / 0.17), 0xb08d66, 0.75)
    for s in (0.50, 0.80):
        p.put(np.abs(v - s) < 0.032, HIDE_DARK).put(np.abs(v - s) < 0.020, 0x94714f, 0.8).put((np.abs(v - s) < 0.036) & (np.abs(u - 0.32) < 0.05), BRASS_LIGHT)
    return p.c


add('glove', glove, 10, [0, 0.10, 0.34, 0.36, 0.65, 1.0], (120, 120), paint_glove, wrist_weights)


def gauntlet(u, v, fine):
    """Her right arm: a steel tube flared to a bell at both ends."""
    x, r = np.interp(v, [0, 0.10, 0.30, 0.62, 0.80, 1.0], [0.535, 0.520, 0.575, 0.690, 0.735, 0.785]), np.interp(v, [0, 0.10, 0.30, 0.62, 0.80, 1.0], [0.048, 0.071, 0.060, 0.042, 0.039, 0.050])
    a = u * 2 * PI
    ridge = 0.006 * np.exp(-np.abs(np.sin((a - PI / 2) / 2)) / 0.15)
    if fine:
        ridge = ridge + 0.003 * gauss(((v - 0.33) / 0.09) % 1 - 0.5, 0.2) * (v > 0.33) * (v < 0.60)
    return xyz(-(x - 0.024 * np.sin(a) * (v < 0.2)), (r + ridge) * np.cos(a), 1.521 + (r + ridge) * np.sin(a))


def paint_gauntlet(u, v, P, N):
    p = steel(Paint(u.shape, STEEL), P, N, 0.10)
    p.put(np.abs(v - 0.165) < 0.010, STEEL_DARK, 0.85).put(v < 0.15, 0xdcdedc, 0.35)
    p.put((np.hypot(((u * 9) % 1 - 0.5) * 0.045, (v - 0.215) * 0.25) < 0.0055), BRASS_LIGHT)
    f = ((v - 0.33) / 0.09) % 1
    p.put((np.abs(f - 0.0) < 0.07) & (v > 0.32) & (v < 0.62), STEEL_DARK, 0.75)
    p.put(np.abs(v - 0.80) < 0.014, STEEL_DARK, 0.9).put(v > 0.94, 0x45484e, 0.8)
    return p.c


add('gauntlet', gauntlet, 12, [0, 0.10, 0.30, 0.62, 0.80, 1.0], (150, 130), paint_gauntlet, right_weights(wrist_weights))

# ---- hands: leather on her left, steel plates on her right


def paint_glove_hand(u, v, P, N):
    p = leather(Paint(u.shape, 0x7a5d45), P)
    p.put(np.abs((v * 3.2) % 1 - 0.5) < 0.05, HIDE_DARK, 0.65)
    return p.put(N[..., 2] > 0.5, 0xa08060, 0.35).c


def paint_steel_hand(u, v, P, N):
    p = steel(Paint(u.shape, STEEL), P, N, 0.05)
    p.put(np.abs((v * 4) % 1 - 0.5) < 0.085, 0x2b2c31, 0.85)
    return p.c


first = len(M.pieces)
M.hands(paint_glove_hand, size=1.06, segs=4)
for q in M.pieces[first:]:
    q.mirror = False
    add(q.name + '_right', flip(q.fn), q.us, q.vs, q.size, paint_steel_hand, right_weights(q.weights))

# ================================================================ the wolf's pelt over her shoulders


class Tufts:
    """A hem of `n` uneven tufts: `us` has a column in every notch and at every tip."""

    def __init__(self, n, seed):
        rnd = np.random.default_rng(seed)
        w = rnd.uniform(0.6, 1.4, n)
        self.notch = np.concatenate([[0], np.cumsum(w) / w.sum()])
        self.tip = self.notch[:-1] + np.diff(self.notch) * rnd.uniform(0.30, 0.70, n)
        self.long = rnd.uniform(0.75, 1.15, n) * np.where(np.arange(n) % 2, 1.0, 0.72)
        self.n, self.us = n, np.sort(np.concatenate([self.notch, self.tip]))

    def __call__(self, u):
        """0 between two tufts, up to 1 at a tip; and how long each is."""
        i = np.clip(np.searchsorted(self.notch, u, side='right') - 1, 0, self.n - 1)
        a, m, b = self.notch[i], self.tip[i], self.notch[i + 1]
        return np.where(u < m, (u - a) / (m - a), (b - u) / (b - m)), self.long[i]


def pelt(tufts, rows, seed, shade, across, down):
    """A ring of fur; `rows(t, tooth, long)` gives (v, half width, half depth, z) from the neck to the tips."""
    def fn(u, v, fine, even=False):
        t = turn(u)
        tooth, long = tufts(u)
        if even:
            tooth, long = 0.5 + 0 * u, 1.0 + 0 * u
        guard = 1 - 0.75 * sm(0.55, 0.95, np.sin(t))  # short under the shield
        guard = guard * (1 + 0.25 * sm(0.3, 0.9, -np.sin(t)))
        R = rows(t, tooth * guard, long)
        k = [r[0] for r in R]
        rx, ry, z = (sum(np.interp(v, k, np.eye(len(R))[i]) * r[j] for i, r in enumerate(R)) for j in (1, 2, 3))
        if fine:
            d = 0.0035 * locks(u, v)[1] * sm(0.0, 0.15, v)
            rx, ry, z = rx + d, ry + d, z + 0.6 * d
        front = sm(0.3, 1.0, np.cos(t))
        return ring(t, rx, ry, 0.014 - 0.010 * front, z - 0.034 * front * sm(0.0, 0.3, v))

    def locks(u, v):
        """Short tufts of hair in rows, each lying over the row below: (0 at a tuft's root to 1 at its tip, how thick it is there)."""
        q = v * down + 0.30 * noise2(u * 20, v * 3, seed + 6)
        along, thick = np.zeros(u.shape), np.zeros(u.shape)
        for back in (0, 1):  # the row that starts here, then the end of the one above, over it
            i = np.floor(q) - back
            x = u * across + 0.5 * (i % 2) + 0.35 * noise2(u * 30, i * 3.7, seed + 7) + 0.25 * np.sin(q * 2 + 9 * u)
            c = np.floor(x)
            rnd = np.modf(np.abs(np.sin(c * 127.1 + i * 311.7 + seed) * 43758.5))[0]
            dx = np.abs((x - c) * 2 - 1)
            ragged = 0.14 * noise2(u * across * 7, q * 0.8, seed + 8)
            length = (0.72 + 0.26 * rnd) * (1 - 0.42 * dx ** 1.5) + ragged
            k = (q - i) / 1.75 / np.maximum(length, 0.2)
            on = sm(1.05, 0.88, k) if back else 1.0
            along = along * (1 - on) + np.clip(k, 0, 1) * on
            thick = thick * (1 - on) + (1 - 0.6 * dx ** 2) * sm(0.0, 0.4, k) * sm(1.1, 0.8, k) * on
        return along, thick

    def paint(u, v, P, N):
        tooth, long = tufts(u)
        k, thick = locks(u, v)
        hairs = 0.6 * noise2(u * across * 5, v * down * 1.6, seed + 1) + 0.6 * noise2(u * across * 11, v * down * 2.2, seed + 2)
        k = k + 0.20 * hairs
        p = Paint(u.shape, WOLF).mul(shade * (1 + 0.10 * noise(P, 12)))
        p.put(sm(0.42, 0.05, k), 0x3b322c, 0.88)  # dark at the root, grey-brown, pale at the tip
        p.put(sm(0.60, 0.95, k), 0xc4b7a3, 0.70)
        p.mul(1 + 0.24 * hairs)
        back = sm(1.9, 2.4, np.abs(turn(u)))
        p.put(sm(-0.1, 0.6, noise2(u * 12, v * 1.5, 3) + 0.4 * back), 0x5e544c, 0.40)  # the dark saddle of a wolf
        p.put(sm(0.30, 0.0, tooth) * sm(0.65, 1.0, v), WOLF_DARK, 0.35)
        return p.put(sm(0.82, 1.0, v) * sm(0.1, 0.7, tooth), 0xc9bdaa, 0.35).c
    return fn, paint


def fur_light(p, fn):
    """Light the piece `p` as one soft roll of fur, with none of the facets of its tufts."""
    axis = lambda P: np.array([0, 0.01, 1.40])
    soft = Piece('soft', lambda u, v, fine: fn(u, v, False, even=True), 1, 1, (1, 1), None, None, axis=axis)
    own = p.normals

    def normals(u, v, fine):
        n = soft.normals(u, v, False)
        if fine:
            n = n + 0.8 * (own(u, v, True) - own(u, v, False))
            n = n / np.linalg.norm(n, axis=-1, keepdims=True)
        return n
    p.normals = normals


def fur_weights(p):
    side = 'L' if p.x > 0 else 'R'
    return bc.blend({'spine': 1.0}, {f'upperArm_{side}': 1.0}, bc.smooth(0.12, 0.25, abs(p.x)) * 0.6)


def low_rows(t, k, long):
    side = np.sin(t) ** 4  # over the arms it lies flat in the T-pose and falls with them
    return [(0, 0.085, 0.080, 1.590), (0.30, 0.205, 0.156, 1.592 + 0.026 * side), (0.66, 0.262 + 0.050 * k, 0.196 + 0.012 * k, 1.500 + 0.095 * side - 0.030 * k * (1 - side)),
            (1.0, 0.232 + 0.120 * k * long, 0.176 + 0.022 * k * long, 1.470 + 0.105 * side - (0.135 - 0.115 * side) * k * long)]


def high_rows(t, k, long):
    side = np.sin(t) ** 4
    return [(0, 0.052, 0.058, 1.560), (0.28, 0.096, 0.096, 1.630), (0.66, 0.182 + 0.02 * k, 0.158 + 0.010 * k, 1.606 + 0.010 * k),
            (1.0, 0.186 + 0.070 * k * long, 0.166 + 0.026 * k * long, 1.556 + 0.030 * side - (0.066 - 0.036 * side) * k * long)]


for name, n, rows, seed, shade, across, down, size, vs in (('pelt', 23, low_rows, 2, 0.94, 52, 6, (680, 150), [0, 0.30, 0.66, 1.0]), ('ruff', 21, high_rows, 5, 1.10, 44, 5, (600, 140), [0, 0.28, 0.66, 1.0])):
    tufts = Tufts(n, seed)
    fn, paint = pelt(tufts, rows, seed, shade, across, down)
    add(name, fn, tufts.us, vs, size, paint, fur_weights, axis=lambda P: np.array([0, 0.01, 1.40]), ao=0.7)
    fur_light(M.pieces[-1], fn)


def paint_paw(u, v, P, N):
    k = noise2(u * 26, v * 7, 4) + 0.6 * noise2(u * 60, v * 9, 6)
    p = Paint(u.shape, 0x4d443d).put(sm(0.0, -0.5, k), 0x2b2521, 0.8).put(sm(0.05, 0.6, k), WOLF, 0.8).put(sm(0.66, 0.9, v), 0x9c8f7e, 0.55)
    p.put((v > 0.80) & (np.abs((u * 6) % 1 - 0.5) > 0.40), 0x2a2420, 0.85)
    return p.put((v > 0.93) & (np.abs((u * 6) % 1 - 0.5) < 0.22), 0x1d1917).c


# The wolf's forepaws, crossed under the brooch.
for name, path in (('paw_R', [(-0.060, -0.150, 1.545), (-0.016, -0.200, 1.505), (0.026, -0.215, 1.440), (0.046, -0.206, 1.375), (0.050, -0.206, 1.325)]),
                   ('paw_L', [(0.060, -0.146, 1.545), (0.010, -0.190, 1.500), (-0.026, -0.204, 1.425), (-0.046, -0.196, 1.350), (-0.052, -0.196, 1.292)])):
    add(name, tube(path, [(0.034, 0.014), (0.029, 0.016), (0.023, 0.015), (0.029, 0.019), (0.014, 0.009)], (0, -1, 0)), 6, [0, 0.25, 0.5, 0.75, 0.9, 1.0], (50, 90), paint_paw, bc.rigid('spine'), ao=0.6)


def brooch(u, v, fine):
    """An iron ring brooch that pins the pelt, with a brass boss."""
    a = turn(u)
    r = np.interp(v, [0, 0.3, 0.6, 0.72, 1.0], [0.036, 0.040, 0.030, 0.020, 0.0])
    h = np.interp(v, [0, 0.3, 0.6, 0.72, 1.0], [0.02, -0.006, -0.010, -0.004, -0.018])
    return xyz(r * np.sin(a), -0.222 + h + 0.20 * r * np.cos(a), 1.500 + r * np.cos(a))


def paint_brooch(u, v, P, N):
    return iron(u.shape, P, N).put((np.abs((u * 10) % 1 - 0.5) < 0.09) & (v < 0.62), 0x25262a, 0.8).put(np.abs(v - 0.68) < 0.05, 0x1b1614).put(v > 0.73, brass(u.shape, P, N).c).c


add('brooch', brooch, 10, [0, 0.3, 0.6, 0.72, 1.0], (60, 50), paint_brooch, bc.rigid('spine'), axis=lambda P: np.array([0, 0.1, 1.5]))

# ================================================================ the round shield, worn as a pauldron: it stands upright beside the shoulder and hardly follows the arm, which swings inside it
CENTRE = np.array([0.338, 0.030, 1.480])
OUT = np.array([0.76, 0.58, 0.28])
OUT = OUT / np.linalg.norm(OUT)
ALONG = np.cross([0, 1.0, 0], OUT)
ALONG = ALONG / np.linalg.norm(ALONG)
ACROSS = np.cross(OUT, ALONG)
FACE_ROWS = [(0, 0.0, 0.124), (0.07, 0.034, 0.112), (0.15, 0.064, 0.072), (0.18, 0.090, 0.066), (0.32, 0.160, 0.050), (0.45, 0.226, 0.022), (0.47, 0.230, 0.034), (0.56, 0.272, 0.022), (0.60, 0.280, 0.000), (0.64, 0.268, -0.020),
             (0.72, 0.226, -0.004), (1.0, 0.0, 0.030)]
FACE = lambda v: [np.interp(v, [r[0] for r in FACE_ROWS], [r[i] for r in FACE_ROWS]) for i in (1, 2)]
SIDES = 22
NOTCHES = ((0.9, 0.024), (2.35, 0.030), (4.3, 0.020))


def shield(u, v, fine):
    r, h = FACE(v)
    a = u * 2 * PI
    if fine:
        x, y = r * np.cos(a), r * np.sin(a)
        plank = np.abs(((y / 0.062) % 1) - 0.5)
        wood = ((v > 0.18) & (v < 0.45)) | (v > 0.72)
        h = h - 0.005 * sm(0.46, 0.49, plank) * wood * np.where(v > 0.7, -1, 1) + 0.002 * noise2(x * 9, y * 90, 3) * wood
        for at, deep in NOTCHES:
            r = r - deep * 0.35 * gauss(((a - at + PI) % (2 * PI)) - PI, 0.035) * (v > 0.5) * (v < 0.68)
    return CENTRE + ALONG * (r * np.cos(a))[..., None] + ACROSS * (r * np.sin(a))[..., None] + OUT * h[..., None]


def paint_shield(u, v, P, N):
    x, y = (P - CENTRE) @ ALONG, (P - CENTRE) @ ACROSS
    r, a = np.hypot(x, y), np.arctan2(y, x)
    grain = noise(xyz(x * 8, y * 110, 0 * x), 1.0) + 0.5 * noise(xyz(x * 20, y * 260, 0 * x), 1.0)
    bare = Paint(u.shape, WOOD).mul(1 + 0.16 * grain + 0.10 * np.sin(np.floor(y / 0.062) * 2.4))
    seam = np.abs(((y / 0.062) % 1) - 0.5) > 0.475
    # The painted face: four curling arms, slate on cream, flaked to the wood.
    swirl = ((a / (2 * PI) * 4 + r * 5.2) % 1)
    edge = np.minimum(np.abs(swirl - 0.5), np.minimum(swirl, 1 - swirl)) * r * 1.57
    p = Paint(u.shape, CREAM).put(swirl > 0.5, SLATE).put(edge < 0.0045, 0x2d2a28, 0.85)
    p.mul(1 + 0.07 * grain + 0.10 * noise2(x * 14, y * 14, 6))
    flake = sm(0.55, 0.75, noise2(x * 26, y * 34, 2) + 0.5 * noise2(x * 80, y * 110, 5) + 0.7 * sm(0.19, 0.235, r))
    p.put(flake, bare.c)
    for x0, y0, lean, half in ((0.09, 0.12, 0.6, 0.075), (-0.13, 0.06, -0.9, 0.055), (0.02, -0.15, 0.25, 0.065), (0.15, -0.05, -1.4, 0.045), (-0.09, -0.12, 1.1, 0.04)):  # sword cuts
        c, s = math.cos(lean), math.sin(lean)
        al, off = (x - x0) * c + (y - y0) * s, (y - y0) * c - (x - x0) * s
        w = 0.0042 * np.clip(1 - (al / half) ** 2, 0, 1)
        p.put((np.abs(off) < w), 0x2a1c14, 0.95).put((np.abs(off - 1.5 * w) < 0.6 * w), 0xe2cda0, 0.8)
    p.put(seam, 0x241a14, 0.85)
    m = iron(u.shape, P, N)
    ring_mark = ((np.abs(v - 0.165) < 0.008) | (np.abs(v - 0.458) < 0.007))
    rivet = np.hypot(((u * 16) % 1 - 0.5) * 2 * PI * 0.25 / 16, r - 0.252)
    m.put(rivet < 0.0085, 0xd6d3c8).put(np.abs(rivet - 0.0105) < 0.0022, 0x26262a, 0.8)
    for at, deep in NOTCHES:
        m.put(gauss(((a - at + PI) % (2 * PI)) - PI, 0.022), 0x1e1e22, 0.9)
    m.put((v < 0.14) & (np.abs((u * 6) % 1 - 0.5) < 0.05) & (v > 0.03), 0x333439, 0.55)
    p.put((v < 0.18) | (v > 0.45), m.c).put(ring_mark, 0x1d1b1b, 0.9)
    p.put(gauss(v - 0.19, 0.012) * (v > 0.18), 0x2a201a, 0.7)
    # Inside: bare planks, an iron bar and her arm's straps.
    inside = v > 0.665
    bare.put(seam, 0x20150f, 0.9).put(np.abs(x) < 0.018, HIDE_DARK).put(np.abs(x) < 0.013, HIDE_LIGHT, 0.6)
    bare.put(np.abs(np.abs(x) - 0.13) < 0.016, leather(Paint(u.shape, HIDE), P).c)
    return p.put(inside, bare.c).c


add('shield', shield, SIDES, [r[0] for r in FACE_ROWS if r[0] not in (0.32, 0.07)], (460, 250), paint_shield, lambda p: {'upperArm_L': 0.10, 'spine': 0.90}, axis=lambda P: CENTRE - OUT * 0.004, ao=0.8)

# ================================================================ the head
BIG = 1.045
HEAD_ROWS = [
    (1.54, 0.036, 0.036, 0.046), (1.590, 0.035, 0.037, 0.046), (1.604, 0.035, 0.046, 0.050), (1.613, 0.028, 0.072, 0.053), (1.622, 0.032, 0.082, 0.058), (1.638, 0.046, 0.0845, 0.070),
    (1.658, 0.0570, 0.085, 0.082), (1.685, 0.0660, 0.086, 0.092), (1.710, 0.0710, 0.087, 0.099), (1.740, 0.0725, 0.089, 0.102), (1.775, 0.068, 0.082, 0.096), (1.800, 0.050, 0.062, 0.075)]
EYE = (0.0325, 1.7050)
EYE_SIZE = (0.0168, 0.0104)
TILT, OPEN = 0.10, 0.52
MOUTH = 1.6480


def relief(ax, z, front, fine):
    k = np.clip((1.720 - z) / (1.720 - 1.6765), 0, 1)
    d = (0.0205 * np.where(z > 1.6765, k ** 1.15, sm(1.6590, 1.6780, z)) + 0.0014 * gauss(z - 1.6790, 0.006)) * gauss(ax, 0.0062 + 0.0028 * k)
    d = d + 0.0024 * gauss(ax - 0.0086, 0.0042) * gauss(z - 1.6740, 0.005)
    d = d - 0.0080 * gauss(ax - 0.0320, 0.0190) * gauss(z - 1.7060, 0.0135)
    d = d + 0.0016 * gauss(z - 1.7330, 0.0100) * sm(0.066, 0.03, ax)
    d = d + 0.0048 * gauss(ax - 0.0460, 0.0160) * gauss(z - 1.6840, 0.0140)
    d = d - 0.0006 * gauss(ax - 0.0390, 0.0140) * gauss(z - 1.6600, 0.0140)
    d = d + 0.0060 * gauss(ax, 0.0155) * gauss(z - MOUTH - 0.0040, 0.0040) + 0.0060 * gauss(ax, 0.0150) * gauss(z - MOUTH + 0.0050, 0.0056)
    d = d - 0.0012 * gauss(ax, 0.014) * gauss(z - 1.6365, 0.0045) + 0.0042 * gauss(ax, 0.0130) * gauss(z - 1.6235, 0.0080)
    if fine:
        e = np.sqrt(((ax - EYE[0]) / 0.0180) ** 2 + ((z - EYE[1]) / 0.0112) ** 2)
        d = d + 0.0045 * sm(1.05, 0.2, e) - 0.0014 * gauss(e - 1.18, 0.12)
        d = d - 0.0030 * gauss(z - MOUTH, 0.0011) * sm(0.021, 0.016, ax)
        d = d - 0.0011 * gauss(ax, 0.0020) * gauss(z - 1.6600, 0.0035)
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
    p = Paint(u.shape, SKIN)
    skin(p, P, 0.3, 0xcc8468)
    shade = lambda cx, cz, rx, rz, c, a: p.put(front * gauss(x - cx, rx) * gauss(z - cz, rz), c, a)
    shade(0.043, 1.6780, 0.018, 0.012, 0xe29478, 0.32)  # weather in her cheeks
    shade(0.0, 1.6790, 0.008, 0.006, 0xd8826a, 0.30)
    shade(0.050, 1.662, 0.010, 0.012, 0xc98a6c, 0.30)
    shade(0.046, 1.690, 0.010, 0.006, 0xf6dcc4, 0.45)
    shade(0.0, 1.700, 0.0028, 0.014, 0xf6dcc4, 0.45)
    shade(0.0, 1.6355, 0.010, 0.0025, 0xc08a6c, 0.30)
    shade(0.0, 1.6680, 0.0110, 0.0060, 0xf2c4a4, 0.85)
    freckle = sm(0.62, 0.85, noise(P, 330)) * (gauss(x - 0.028, 0.022) * gauss(z - 1.6830, 0.009))
    p.put(front * freckle, 0xc08058, 0.25)
    p.put(sm(1.616, 1.600, z), 0xa87862, 0.65)
    p.put(front * sm(0.0026, 0.0012, np.hypot(x - 0.0056, (z - 1.6700) * 1.5)), 0x8a4c3a, 0.65)
    ex = ((x - EYE[0]) * math.cos(TILT) + (z - EYE[1]) * math.sin(TILT)) / EYE_SIZE[0]
    ez = ((z - EYE[1]) * math.cos(TILT) - (x - EYE[0]) * math.sin(TILT)) / EYE_SIZE[1]
    lid = 1 - 0.85 * ex ** 2
    shade(0.036, 1.7155, 0.018, 0.0065, 0x9a6650, 0.55)
    shade(0.034, 1.6935, 0.013, 0.0030, 0xb07a66, 0.45)
    p.put(front & (ez > 0) & (ez < 1.12 * lid) & (np.abs(ex) < 1.08), 0xc08a70, 0.75)
    p.put(front * gauss(ez - 0.86 * lid, 0.12) * (np.abs(ex) < 0.8), 0xeac4a8, 0.5)
    p.put(front * gauss(ez - 1.16 * lid - 0.03, 0.06) * (np.abs(ex) < 1.0), 0x7a4a3a, 0.75)
    paint_eyes(p, P, EYE, EYE_SIZE, iris=0x5f9a8c, rim=0x24453f, white=0xf2ebe0, lid=0x2a1812, tilt=TILT, open_=OPEN)
    shade(0.030, 1.6905, 0.012, 0.0018, 0x9c6a58, 0.45)  # tired under the eyes
    p.put(front * sm(1.752, 1.785, z + 0.004 * noise2(X * 260, z * 20, 2)), 0xb98a58, 0.55)  # short hairs at the hairline
    # Dark lashes, thicker to the outside.
    edge = np.where(ex < 0.80, OPEN * lid, OPEN * (1 - 0.85 * 0.64) + 0.70 * (ex - 0.80))
    thick = np.interp(ex, [-1.10, -0.6, 0.3, 0.95, 1.40], [0.04, 0.12, 0.22, 0.28, 0.0])
    p.put(front & (ex > -1.10) & (ex < 1.40) & (ez > edge - 0.08) & (ez < edge + thick), 0x1e120e, 0.97)
    comb = np.abs(((ex * 5.5 - (ez - edge) * 1.3) % 1) - 0.5) * 2
    reach = np.interp(ex, [-0.4, 0.4, 1.0, 1.30], [0.0, 0.18, 0.30, 0.0])
    p.put(front & (ex > -0.4) & (ex < 1.30) & (ez > edge) & (ez < edge + thick + reach * (1 - comb)), 0x1e120e, 0.9)
    # Thin arched brows, one lifted: she has heard that offer before.
    lift = np.where(X < 0, 0.0040, 0.0) * sm(0.018, 0.045, x)
    bz = np.interp(x, [0.012, 0.022, 0.034, 0.046, 0.056, 0.066], [1.7305, 1.7340, 1.7370, 1.7378, 1.7350, 1.7285]) + lift
    bw = np.interp(x, [0.0115, 0.016, 0.030, 0.046, 0.066], [0.0, 0.0027, 0.0027, 0.0019, 0.0])
    p.put(front & (np.abs(z - bz) < bw), 0x70482a, 0.90)
    # Full lips, up at one corner.
    m = MOUTH + 0.24 * np.clip(-X - 0.003, 0, 1) + 0.0007 * np.cos(X * 420) * (x < 0.015)
    half = 0.0195
    up = 0.0070 * np.clip(1 - (x / half) ** 1.6, 0, 1) * (1 - 0.24 * gauss(x, 0.0032))
    lo = 0.0092 * np.clip(1 - (x / (half * 0.97)) ** 2.8, 0, 1)
    lips = front & (z < m + up) & (z > m - lo) & (x < half)
    p.put(lips, 0xb45a50).put(lips * sm(m, m + 0.004, z), 0x964238, 0.7).put(lips * gauss(z - m + 0.0048, 0.0018) * gauss(x, 0.0085), 0xe39c8c, 0.7)
    p.put(front & (np.abs(z - m) < 0.0009) & (x < 0.0212), 0x3d1410, 0.95)
    p.put(front * gauss(-X - 0.0235, 0.0022) * gauss(z - m, 0.0035), 0x9a6450, 0.6)
    # A scar down her right cheek.
    along, off = z - 1.6780, (-X - 0.0470) + 0.42 * (z - 1.6780)
    p.put(front * (np.abs(along) < 0.013) * gauss(off, 0.0022), 0xc8866e, 0.6).put(front * (np.abs(along) < 0.012) * gauss(off, 0.0010), 0xf8e2d2, 0.95)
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
        return n / np.linalg.norm(n, axis=-1, keepdims=True)
    p.normals = normals


add('head', head, 24, (HEAD_ZS - 1.56) / 0.225, (390, 260), paint_head, bc.rigid('head'), ao=0.15, bump=0.6)
soft_shadows(M.pieces[-1])

# ================================================================ hair: combed back from a side parting to the root of one thick braid
MID = np.array([0, 0.014, 1.722])
ROOT = np.array([0, 0.112, 1.768]) - MID
RIGID = bc.rigid('head')


def scalp(D, more=0.0):
    """The point of the hair's surface in the direction `D` from the middle of the skull."""
    D = D / np.linalg.norm(D, axis=-1, keepdims=True)
    r = np.stack([np.full(D.shape[:-1], 0.0850), np.where(D[..., 1] < 0, 0.1130, 0.1080), np.where(D[..., 2] > 0, 0.1060, 0.1500)], -1)
    k = ((np.abs(D) / r) ** 2.2).sum(-1) ** (-1 / 2.2)
    return MID + D * (k + more)[..., None]


def hairline(t):
    a = np.abs(t)
    z = np.interp(a, [0, 0.30, 0.65, 1.00, 1.22, 1.40, 1.75, 2.4, PI], [1.779, 1.785, 1.782, 1.754, 1.714, 1.668, 1.640, 1.618, 1.606])
    return ring(t, 0.075, 0.093 + 0 * t, 0.0, z + 0.006 * np.sin(t) * sm(1.0, 0.4, a)) - MID


def cap(u, v, fine):
    t = turn(u) - 0.55 * np.sin(turn(u))
    H = hairline(t)
    H = H / np.linalg.norm(H, axis=-1, keepdims=True)
    Q = ROOT / np.linalg.norm(ROOT)
    way = H * (1 - v)[..., None] + Q * v[..., None]
    low = np.abs(t) > 1.25
    way = way + np.sign(t)[..., None] * np.array([0.35, 0, 0]) * (np.sin(PI * v) * sm(0.2, 0.9, np.abs(np.sin(t))) * 0.8)[..., None]
    d = -0.016 * sm(0.14, 0.0, v)
    d = d + 0.010 * gauss(v - 0.20, 0.14) * sm(1.2, 0.5, np.abs(t + 0.45))  # the swoop off her brow, on her right
    d = d - 0.008 * gauss(t - 0.42, 0.10) * sm(0.55, 0.1, v)  # the parting
    if fine:
        d = d + 0.004 * noise2(u * 46, v * 2.0, 2.0) + 0.004 * np.cos(17 * t + 3 * v) * sm(0.0, 0.2, v)
    return scalp(way, d)


def paint_hair(n, seed, root=0.0):
    f = strands(*BLOND, seed, n, root)

    def paint(u, v, P, N):
        if n > 60:
            s = 0.55 * noise2(u * n * 0.5 + 0.4 * np.sin(v * 5), v * 2.0, seed) + 0.6 * noise2(u * n * 1.6 + 1.2 * np.sin(v * 5), v * 3, seed + 9)
            p = Paint(u.shape, BLOND[0]).put(sm(0.0, -0.7, s), BLOND[1], 0.70).put(sm(0.05, 0.7, s), BLOND[2], 0.75)
        else:
            p = Paint(u.shape, 0)
            p.c = f(u, v, P, N) * 1.12
            q = noise2(u * 30 + np.sin(v * 5), v * 3, seed + 2)
            p.put(sm(0.05, 0.5, q), BLOND[2], 0.6).put(sm(-0.15, -0.6, q), BLOND[1], 0.55)
        return p.mul(1 + 0.10 * noise(P, 22)).put(sm(0.5, 1.0, N[..., 2]) * 0.6, 0xf6dfa8, 0.35).c
    return paint


def paint_cap(u, v, P, N):
    t = turn(u) - 0.55 * np.sin(turn(u))
    p = Paint(u.shape, 0)
    p.c = paint_hair(120, 3.0)(u, v, P, N)
    p.put(gauss(t - 0.42, 0.045) * sm(0.55, 0.3, v), 0x8a5f36, 0.85)
    return p.put(sm(0.72, 1.0, v), BLOND[1], 0.45).c


add('cap', cap, 22, [0, 0.10, 0.26, 0.5, 0.76, 1.0], (290, 150), paint_cap, RIGID, ao=0.6, axis=lambda P: MID)

KNOTS = 7.5
PLAIT = 0.86
BRAID = CubicSpline([0, 0.10, 0.26, 0.55, 1.0], np.array([(0, 0.088, 1.768), (0, 0.158, 1.752), (0, 0.208, 1.640), (0, 0.222, 1.420), (0.014, 0.172, 1.02)]))


def lobes(u, v):
    """The chevrons of a plait: how far up its strand's swell each point is, and which side it leans to."""
    s = np.cos(u * 2 * PI)
    k = np.clip(v / PLAIT, 0, 1) * KNOTS + 0.5 * (s > 0) + 0.55 * np.abs(s)
    return np.abs(np.sin(k * PI)), k


def braid(u, v, fine):
    a = u * 2 * PI
    s = np.cos(a)
    r = np.interp(v, [0, 0.06, 0.16, PLAIT - 0.02, PLAIT, 0.89, 0.94, 1.0], [0.034, 0.052, 0.062, 0.036, 0.022, 0.024, 0.032, 0.001])
    swell, k = lobes(u, v)
    on = sm(0.04, 0.12, v) * (v < PLAIT)
    out = sm(0.2, 0.9, np.abs(s))
    w = 1 + on * (0.22 * (np.abs(np.sin((np.clip(v / PLAIT, 0, 1) * KNOTS + 0.5 * (s > 0) + 0.55) * PI)) - 0.55) * out)
    if fine:
        w = w + on * 0.13 * (swell ** 0.6 - 0.6) + 0.03 * strand_noise(u, v * 2, 20, 6)
    return BRAID(v) + xyz(r * w * s, 0.74 * r * w * np.sin(a), 0 * r)


def paint_braid(u, v, P, N):
    swell, k = lobes(u, v)
    s = np.cos(u * 2 * PI)
    on = v < PLAIT
    q = 0.6 * noise2(np.where(on, k * 11 - 0 * s, u * 40), np.where(on, np.abs(s) * 2 + np.floor(k) * 7, v * 9), 5) + 0.5 * noise2(np.where(on, k * 28, u * 90), np.where(on, np.abs(s) * 3, v * 9), 8)
    p = Paint(u.shape, BLOND[0]).put(sm(0.0, -0.7, q), BLOND[1], 0.7).put(sm(0.0, 0.7, q), BLOND[2], 0.85)
    p.put(on * sm(0.55, 0.05, swell), 0x5e3c1c, 0.85).put(on * sm(0.7, 1.0, swell), BLOND[2], 0.30)
    band = np.abs(v - PLAIT - 0.005) < 0.022
    return p.put(band, leather(Paint(u.shape, RUST_DARK), P).c).put(np.abs(v - PLAIT - 0.005) < 0.007, BRASS_LIGHT).c


BV = np.concatenate([[0, 0.06], np.linspace(0.12, PLAIT - 0.02, 13), [PLAIT + 0.01, 0.94, 1.0]])
add('braid', braid, 8, BV, (120, 320), paint_braid, falling(1.46, 1.62), ao=0.5)

# Locks that have worked loose: a long one down each cheek, short ones on the brow and at the nape.
LOCK = [(0.010, 0.014), (0.012, 0.020), (0.010, 0.017), (0.007, 0.011), (0.0006, 0.0006)]
thin = lambda k: [(a * k, b * k) for a, b in LOCK]
for name, path, k, seed in (
        ('lock_R', [(-0.004, -0.050, 1.812), (-0.050, -0.086, 1.798), (-0.082, -0.074, 1.742), (-0.081, -0.068, 1.670), (-0.070, -0.090, 1.610)], 1.10, 1.0),
        ('lock_L', [(0.034, -0.046, 1.812), (0.066, -0.070, 1.792), (0.086, -0.058, 1.735), (0.080, -0.060, 1.665), (0.084, -0.082, 1.602)], 1.00, 4.0),
        ('wisp_R', [(0.010, -0.068, 1.808), (-0.022, -0.102, 1.788), (-0.052, -0.098, 1.756), (-0.066, -0.085, 1.724), (-0.062, -0.090, 1.692)], 0.50, 7.0),
        ('wisp_L', [(0.036, -0.064, 1.808), (0.052, -0.090, 1.786), (0.068, -0.086, 1.756), (0.074, -0.076, 1.730), (0.070, -0.084, 1.704)], 0.42, 9.0)):
    add(name, tube(path, thin(k), (0, -1, 0.1), ridges=0.10, n_ridges=3, seed=seed), 5, 6, (36, 110), paint_hair(14, seed), RIGID, ao=0.3)

# A thin plait from her right temple back to the braid's root.
SIDE = CubicSpline(np.linspace(0, 1, 5), np.array([scalp(np.array([q]) - MID, 0.004)[0] for q in [(-0.066, -0.070, 1.768), (-0.084, -0.020, 1.764), (-0.082, 0.035, 1.758), (-0.060, 0.085, 1.758), (-0.018, 0.115, 1.764)]]))


def side_plait(u, v, fine):
    r = 0.0125 * np.interp(v, [0, 0.1, 0.9, 1], [0.4, 1, 1, 0.4]) * (1 + 0.12 * np.cos(v * 18 * PI + u * 2 * PI))
    a = u * 2 * PI
    return SIDE(v) + xyz(0.7 * r * np.cos(a), 0 * r, 1.15 * r * np.sin(a))


def paint_side(u, v, P, N):
    k = np.abs(((v * 11 + np.abs(((u + 0.25) % 0.5) - 0.25) * 2.4) % 1) - 0.5) * 2
    return Paint(u.shape, 0xdcb26e).put(sm(0.45, 1.0, k), 0x5e3c1c, 0.85).put(sm(0.4, 0.0, k), BLOND[2], 0.6).c


add('side_plait', side_plait, 5, 8, (30, 130), paint_side, RIGID, ao=0.4)

result = M.finish()
