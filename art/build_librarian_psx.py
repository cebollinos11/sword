"""
Generates the Librarian Body, made as a PlayStation character (Metal Gear Solid's level of detail): a severe lorekeeper in huge round
spectacles and a long Team-coloured gown, who carries her archive, big books and rolled scrolls, on a wooden frame on her back.

    python art/build_librarian_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

FLAT = {'shelf', 'post', 'book0', 'book1', 'book2', 'scroll0', 'scroll1'}  # drawn with hard edges


class Boxy(Model):
    """A Model whose boxes and rolls (`FLAT`) keep hard edges: each of their triangles is lit as the plane it is."""

    def _build(self, B, p, mirror):
        n = super()._build(B, p, mirror)
        if p.name in FLAT:
            me = B.parts[-1].data
            me.normals_split_custom_set([tuple(f.normal) for f in me.polygons for _ in f.loop_indices])
        return n


M = Boxy('librarian_psx', ps1=True)

SKIN, SKIN_SHADE = 0xd3ab92, 0x9a7264
INK, INK_DARK, PARCHMENT, OXBLOOD, WOOD, HAIR = 0x2b3a58, 0x1a2133, 0xd2c19a, 0x5e2227, 0x68452b, 0x73675d


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


# ---- the gown (Team colour): narrow to the knee, flaring at the foot, with a parchment panel let into its front
GOWN = profile([  # z: half width, half depth, y of the middle
    (0.05, 0.310, 0.290, 0.030), (0.22, 0.228, 0.232, 0.034), (0.50, 0.172, 0.172, 0.020), (0.80, 0.170, 0.140, 0.004), (0.96, 0.164, 0.126, 0.0),
    (1.16, 0.112, 0.090, 0.0), (1.30, 0.132, 0.104, -0.004), (1.42, 0.150, 0.100, 0.0)])
GOWN_Z = np.array([1.42, 1.30, 1.16, 0.96, 0.72, 0.46, 0.22, 0.05])
GOWN_V = (1.42 - GOWN_Z) / 1.37


def half_panel(z):
    """Half the panel's width, as an angle round her."""
    return 0.26 + 0.12 * sm(0.8, 1.2, z)



def gown(u, v, fine):
    z = 1.42 - v * 1.37
    rx, ry, y0 = GOWN(z)
    fold = 0.030 * sm(0.70, 0.05, z) * (0.5 - 0.5 * np.cos(5 * 2 * PI * u))
    g = half_panel(z)
    return ring(g + u * (2 * PI - 2 * g), rx + fold, ry + fold, y0, z)


def panel(u, v, fine):
    z = 1.42 - v * 1.37
    rx, ry, y0 = GOWN(z)
    return ring((u - 0.5) * 2 * half_panel(z), rx, ry, y0, z)


def paint_gown(u, v, P, N):
    p = Paint(u.shape, TEAM).mul(1.04 - 0.08 * np.cos(5 * 2 * PI * u) * sm(0.35, 0.8, v))
    return p.mul(1 - 0.28 * sm(0.55, 1.0, v))


M.add('gown', gown, 10, GOWN_V, (104, 88), paint_gown, bc.drape_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 0.7]))
M.add('panel', panel, 2, GOWN_V, (20, 70), lambda u, v, P, N: Paint(u.shape, PARCHMENT).mul(1 - 0.25 * sm(0.6, 1.0, v)), bc.drape_weights, closed=False, axis=lambda P: np.array([0, 0.1, 0.7]))

# ---- the yoke over her shoulders, ending in a high parchment collar
YOKE = profile([(1.33, 0.146, 0.118, -0.002), (1.42, 0.168, 0.114, 0.0), (1.50, 0.172, 0.088, 0.004), (1.548, 0.112, 0.066, 0.006), (1.572, 0.057, 0.056, 0.004), (1.625, 0.062, 0.066, 0.0)])


def yoke(u, v, fine):
    t = turn(u)
    z = 1.33 + v * 0.295
    rx, ry, y0 = YOKE(z)
    return ring(t, rx, ry, y0, z)


M.add('yoke', yoke, 10, (np.array([1.33, 1.42, 1.50, 1.548, 1.572, 1.625]) - 1.33) / 0.295, (72, 40),
      lambda u, v, P, N: Paint(u.shape, INK).put(P[..., 2] > 1.566, PARCHMENT), bc.trunk_weights)

# ---- the sleeves: close at the shoulder, a long wide bell from the elbow


def paint_sleeve(u, v, P, N):
    return Paint(u.shape, INK).put(v > 0.90, INK_DARK)


SLEEVE = [(0.11, 0.004, 1.488), (0.19, 0, 1.512), (0.32, 0, 1.52), (0.47, 0, 1.518), (0.62, 0, 1.508), (0.755, 0, 1.495), (0.70, 0, 1.518)]
SLEEVE_R = [(0.048, 0.052), (0.066, 0.070), (0.053, 0.056), (0.050, 0.054), (0.084, 0.106), (0.120, 0.158), (0.022, 0.022)]


def sleeve(u, v, fine):
    k = np.linspace(0, 1, len(SLEEVE))
    c = [np.interp(v, k, [q[i] for q in SLEEVE]) for i in range(3)]
    a, b = (np.interp(v, k, [r[i] for r in SLEEVE_R]) for i in range(2))
    t = u * 2 * PI
    return xyz(c[0], c[1] + a * np.cos(t), c[2] + b * np.sin(t))


M.add('sleeve', sleeve, 7, 6, (50, 62), paint_sleeve, arm_weights, mirror=True, axis=lambda P: xyz(P[..., 0], 0, 1.515))
M.mitts(flat(SKIN))

# ---- shins and plain shoes, mostly hidden
M.add('shin', tube([(0.1, 0.008, 0.36), (0.1, 0.008, 0.22), (0.1, 0.004, 0.07)], [(0.036, 0.040), (0.036, 0.042), (0.030, 0.035)], (0, 1, 0)), 5, 2, (12, 16), flat(INK_DARK), bc.leg_weights, mirror=True)
M.add('shoe', tube([(0.1, 0.062, 0.045), (0.1, 0.030, 0.050), (0.1, -0.050, 0.044), (0.1, -0.120, 0.024), (0.1, -0.190, 0.014)],
                   [(0.020, 0.036), (0.032, 0.048), (0.040, 0.040), (0.038, 0.022), (0.010, 0.010)], (0, 0, 1), sup=3), 6, 4, (20, 20), flat(INK_DARK), bc.foot_weights, mirror=True)

# ---- head: long, thin and stern
HEAD = [  # z: half width, front, back
    (1.592, 0.018, 0.080, 0.030), (1.615, 0.038, 0.086, 0.050), (1.650, 0.054, 0.084, 0.070), (1.695, 0.066, 0.084, 0.088), (1.735, 0.069, 0.088, 0.094),
    (1.775, 0.063, 0.076, 0.084), (1.805, 0.030, 0.035, 0.040)]
HEAD_Z = np.array([1.592, 1.614, 1.644, 1.665, 1.682, 1.712, 1.735, 1.775, 1.805])


def relief(ax, z, front, fine):
    return (0.020 * gauss(ax, 0.013) * sm(1.740, 1.684, z) * sm(1.658, 1.678, z) - 0.006 * gauss(ax - 0.034, 0.018) * gauss(z - 1.710, 0.016)
            + 0.005 * gauss(ax - 0.050, 0.014) * gauss(z - 1.682, 0.012) - 0.005 * gauss(ax - 0.046, 0.014) * gauss(z - 1.645, 0.014))


def paint_head(u, v, P, N):
    """The spectacles are her eyes: only soft brows, drawn down to the nose, and a thin mouth."""
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < -0.03
    p = Paint(u.shape, SKIN)
    p.put(front * gauss(z - 1.7510 - 0.24 * (x - 0.030), 0.0045) * sm(0.006, 0.014, x) * sm(0.060, 0.046, x), 0x4a3a36, 0.75)
    p.put(front * sm(0.021, 0.015, x) * gauss(z - 1.6415 + 0.15 * x, 0.0038), 0x7c3c3a, 0.85)
    return p.put(sm(1.612, 1.598, z), SKIN_SHADE, 0.4)


M.add('head', skull(HEAD, relief, 1.592, 1.805), 12, (HEAD_Z - 1.592) / 0.213, (84, 66), paint_head, bc.rigid('head'), ao=0.08)

# ---- the spectacles: two big blank discs in a dark rim


def lens(u, v, fine):
    t = u * 2 * PI + PI / 8
    r = 0.0405 * np.clip(v / 0.8, 0, 1)
    x, z = 0.0405 + r * np.cos(t), 1.710 + r * np.sin(t)
    return xyz(x, -0.099 + 0.30 * np.maximum(x - 0.03, 0) + 0.014 * np.clip((v - 0.8) / 0.2, 0, 1), z)


M.add('lens', lens, 8, [0, 0.8, 1], (30, 22), lambda u, v, P, N: Paint(u.shape, 0xe6ead8).put(v > 0.62, 0x241c1c), bc.rigid('head'), mirror=True, ao=0, axis=lambda P: np.array([0.04, 0, 1.71]))

# ---- hair drawn tight into a bun, with a quill through it
HAIR_RINGS = profile([(1.60, 0.040, 0.066, 0.022), (1.66, 0.073, 0.088, 0.018), (1.745, 0.079, 0.102, 0.007)])


def hair_shell(u, v, fine):
    a = np.abs(turn(u))
    low = 1.780 - 0.050 * sm(0.55, 1.05, a) - 0.10 * sm(1.05, 1.55, a) - 0.03 * sm(1.6, 2.4, a)
    phi = np.clip(v / 0.5, 0, 1) * PI / 2
    z = np.where(v < 0.5, 1.745 + 0.075 * np.cos(phi), 1.745 + (v - 0.5) / 0.5 * (1.60 - 1.745))
    z = np.maximum(z, low)
    rx, ry, y0 = HAIR_RINGS(z)
    dome = np.sqrt(np.clip(1 - (np.maximum(z - 1.745, 0) / 0.075) ** 2, 0, 1))
    return ring(turn(u), rx * dome, ry * dome, y0, z)


M.add('hair', hair_shell, 12, [0, 0.22, 0.37, 0.5, 0.75, 1.0], (56, 40), flat(HAIR), bc.rigid('head'), bump=0, axis=lambda P: np.array([0, 0.02, 1.70]))
M.add('bun', tube([(0, 0.075, 1.748), (0, 0.095, 1.752), (0, 0.132, 1.758), (0, 0.176, 1.762)], [(0.036, 0.034), (0.054, 0.050), (0.056, 0.052), (0.001, 0.001)], (0, 0, 1)), 6, [0, 0.33, 0.67, 1], (24, 18), flat(HAIR), bc.rigid('head'))


def quill(u, v, fine):
    c = np.array([0.105, 0.130, 1.708]) * (1 - v[..., None]) + np.array([-0.215, 0.150, 1.832]) * v[..., None]
    w = np.interp(v, [0, 0.45, 0.60, 0.8, 1], [0.003, 0.006, 0.024, 0.021, 0.001])
    c[..., 2] += (u - 0.5) * 2 * w
    c[..., 0] += (u - 0.5) * w
    return c


M.add('quill', quill, 1, [0, 0.45, 0.60, 0.8, 1], (8, 30), flat(0xe9e2cf), bc.rigid('head'), closed=False, ao=0.3, axis=lambda P: np.array([0, 1, 1.77]))

# ---- the archive on her back
SPINE = lambda p: {'spine': 1.0}


def box(centre, half, yaw=0.0, roll=0.0):
    """A plain box in 12 triangles, its long way along X: u goes round it (top, back, bottom, front), v from its right end to its left."""
    cy, sy, cr, sr = math.cos(yaw), math.sin(yaw), math.cos(roll), math.sin(roll)

    def fn(u, v, fine):
        k = np.arange(5) / 4
        y = np.interp(u, k, [-1, 1, 1, -1, -1])
        z = np.interp(u, k, [1, 1, -1, -1, 1])
        end = np.clip(np.minimum(v, 1 - v) / 0.2, 0, 1)  # the ends: closed from the top edge down
        x = np.interp(v, [0, 0.2, 0.8, 1], [-1, -1, 1, 1]) * half[0]
        z = (1 - (1 - z) * end) * half[2]
        y = y * half[1]
        x, z = cr * x - sr * z, sr * x + cr * z
        return xyz(centre[0] + cy * x - sy * y, centre[1] + sy * x + cy * y, centre[2] + z)
    return fn


BOX_U, BOX_V = [0, 0.25, 0.5, 0.75, 1], [0, 0.2, 0.8, 1]


def book(name, z0, z1, x, half, yaw, cover):
    """A book lying flat, its back away from her, the edges of its pages showing at both ends."""
    def paint(u, v, P, N):
        t = (P[..., 2] - z0) / (z1 - z0)
        return Paint(u.shape, cover).put(((v < 0.19) | (v > 0.81)) & (t > 0.17) & (t < 0.83) & (P[..., 1] < 0.235 + half[1] - 0.03), PARCHMENT)
    M.add(name, box((x, 0.235, (z0 + z1) / 2), (half[0], half[1], (z1 - z0) / 2), yaw), BOX_U, BOX_V, (44, 40), paint, SPINE, axis=lambda P: np.array([x, 0.235, (z0 + z1) / 2]))


book('book0', 1.110, 1.275, 0.0, (0.265, 0.105), 0.0, 0x2a2c36)
book('book1', 1.275, 1.390, 0.035, (0.220, 0.098), -0.10, 0x9a8258)
book('book2', 1.390, 1.560, -0.020, (0.310, 0.102), 0.08, OXBLOOD)
M.add('shelf', box((0, 0.24, 1.092), (0.235, 0.12, 0.018)), BOX_U, BOX_V, (30, 14), flat(WOOD), SPINE, axis=lambda P: np.array([0, 0.24, 1.092]))
M.add('post', box((0.155, 0.362, 1.345), (0.295, 0.018, 0.024), 0, PI / 2), BOX_U, BOX_V, (12, 36), flat(WOOD), SPINE, mirror=True, axis=lambda P: np.array([0.155, 0.362, 1.40]))


def roll(a, b, r):
    """A rolled scroll from `a` to `b`: a straight six-sided bar with flat ends."""
    a, b = np.array(a, float), np.array(b, float)
    d = (b - a) / np.linalg.norm(b - a)
    s = np.cross(d, [0, 1.0, 0])
    s /= np.linalg.norm(s)
    w = np.cross(d, s)

    def fn(u, v, fine):
        t = u * 2 * PI
        k = np.interp(v, [0, 0.15, 0.85, 1], [0, 0, 1, 1])[..., None]
        q = (r * np.clip(np.minimum(v, 1 - v) / 0.15, 0, 1))[..., None]
        return a + (b - a) * k + q * (np.cos(t)[..., None] * s + np.sin(t)[..., None] * w)
    return fn


def paint_scroll(u, v, P, N):
    return Paint(u.shape, 0xddcfae).put(np.minimum(v, 1 - v) < 0.075, 0x8a6f4a)


for i, (a, b, r) in enumerate([((-0.450, 0.250, 1.575), (0.030, 0.250, 1.602), 0.044), ((0.110, 0.260, 1.500), (0.440, 0.220, 1.775), 0.046)]):
    mid = (np.array(a) + np.array(b)) / 2
    M.add(f'scroll{i}', roll(a, b, r), 6, [0, 0.15, 0.85, 1], (24, 34), paint_scroll, SPINE, axis=lambda P, mid=mid: P[:, :-1].mean(1, keepdims=True) * 0.999 + mid * 0.001)

# ---- its straps, over the shoulders and back under the arms
STRAP = np.array([(0.108, 0.140, 1.495), (0.112, 0.020, 1.572), (0.112, -0.082, 1.500), (0.120, -0.092, 1.400), (0.138, -0.052, 1.300), (0.140, 0.140, 1.240)])


def strap(u, v, fine):
    k = np.linspace(0, 1, len(STRAP))
    c = np.stack([np.interp(v, k, STRAP[:, i]) for i in range(3)], -1)
    side = np.stack([np.interp(v, k, s) for s in ([1, 1, 1, 0.95, 0.5, 0.0], [0, 0, 0.1, 0.25, 0.3, 0.0], [0, -0.3, -0.1, 0.2, 0.8, 1])], -1)
    return c + side * ((u - 0.5) * 0.044)[..., None]


M.add('strap', strap, 1, 5, (8, 40), flat(WOOD), SPINE, closed=False, mirror=True, axis=lambda P: np.array([0.08, 0.03, 1.42]))

result = M.finish()
