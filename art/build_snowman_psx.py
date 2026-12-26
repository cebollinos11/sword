"""
Generates the Snowman Body, the Winter King, made as a PlayStation character: three lopsided faceted snowballs rolled up from a
battlefield, a snapped sword still stuck in them, an icicle beard, a low ice crown, and a Team-coloured scarf and open coat.

    python art/build_snowman_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('snowman_psx', ps1=True)

SNOW, SNOW_SHADE = 0xc3d0dc, 0x8298b0
ICE, ICE_DEEP = 0xb4e0f0, 0x74b4d6
COAL, WOOD, THORN, IRON = 0x1c1f28, 0x3a2c28, 0x5e3020, 0x98a2ae

# ---- faceted shapes: a surface made of flat planes, each painted by the way it faces


def planes(us, vs, G):
    """The surface of flat planes through the grid of points `G[row][column]` at `vs` x `us`."""
    us, vs = np.asarray(us, float), np.asarray(vs, float)

    def fn(u, v, fine):
        i = np.clip(np.searchsorted(us, u, 'right') - 1, 0, len(us) - 2)
        j = np.clip(np.searchsorted(vs, v, 'right') - 1, 0, len(vs) - 2)
        a = ((u - us[i]) / (us[i + 1] - us[i]))[..., None]
        b = ((v - vs[j]) / (vs[j + 1] - vs[j]))[..., None]
        return (G[j, i] * (1 - a) + G[j, i + 1] * a) * (1 - b) + (G[j + 1, i] * (1 - a) + G[j + 1, i + 1] * a) * b

    return fn


def facet_light(p, N, amount=1.0):
    return p.mul(1 + amount * (0.16 * N[..., 2] - 0.07 * N[..., 1] + 0.05 * N[..., 0] - 0.03))


def faceted(colour, amount=1.0):
    return lambda u, v, P, N: facet_light(Paint(u.shape, colour), N, amount)


def paint_snow(u, v, P, N):
    p = Paint(u.shape, SNOW).put(sm(0.0, -0.9, N[..., 2]), SNOW_SHADE, 0.8)
    return facet_light(p, N, 1.9)


def ball(name, centre, radii, nu, nv, size, weights, seed, rough=0.09, lean=(0, 0)):
    """A lopsided snowball: few planes, no two alike, leaning by `lean` (x, y) from its foot to its top."""
    rng = np.random.default_rng(seed)
    us, vs = np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1)
    G = np.zeros((nv + 1, nu + 1, 3))
    for j, v in enumerate(vs):
        phi = PI * (0.06 + 0.88 * v) if 0 < j < nv else PI * v
        t = turn(us + (0.5 / nu if j % 2 else 0) + rng.uniform(-0.16, 0.16, nu + 1) / nu)
        k = 1 + rng.uniform(-rough, rough, nu + 1)
        t[-1], k[-1] = t[0] + 2 * PI, k[0]
        h = -np.cos(phi)
        G[j] = xyz(centre[0] + lean[0] * h + radii[0] * np.sin(phi) * k * np.sin(t), centre[1] + lean[1] * h - radii[1] * np.sin(phi) * k * np.cos(t),
                   centre[2] + radii[2] * h * (1 + 0.3 * (k - 1)))
    M.add(name, planes(us, vs, G), us, vs, size, paint_snow, weights)


def hang(p):
    """The lower ball and the coat over it: they sit on the hips, and give way to the thighs toward the rim."""
    return bc.drape_weights(p, top=0.98, bottom=0.55, shins=0.4, amount=0.72)


ball('belly', (0.025, -0.010, 0.760), (0.330, 0.290, 0.320), 9, 5, (64, 48), hang, 3, lean=(-0.02, 0))
ball('chest', (-0.020, -0.005, 1.290), (0.215, 0.195, 0.240), 8, 4, (56, 40), bc.trunk_weights, 5, lean=(0.03, 0))

# ---- head: a smaller ball with sunken eyes, a heavy brow and a mouth line
HEAD = [(1.550, 0.060, 0.060, 0.060), (1.590, 0.118, 0.118, 0.105), (1.645, 0.152, 0.148, 0.138), (1.700, 0.158, 0.150, 0.150), (1.745, 0.144, 0.138, 0.144),
        (1.785, 0.095, 0.090, 0.100), (1.805, 0.0005, 0.0005, 0.0005)]
HEAD_V = (np.array([1.550, 1.595, 1.640, 1.676, 1.708, 1.738, 1.764, 1.788, 1.805]) - 1.550) / 0.255
HEAD_U = np.linspace(0, 1, 13)


def relief(ax, z, front, fine):
    return -0.028 * gauss(ax - 0.060, 0.030) * gauss(z - 1.706, 0.018) + 0.018 * gauss(z - 1.734, 0.012) * sm(0.12, 0.05, ax) - 0.010 * gauss(z - 1.640, 0.012) * sm(0.09, 0.05, ax)


def head_grid():
    u, v = np.meshgrid(HEAD_U, HEAD_V)
    t = lambda a: turn(a) - 0.45 * np.sin(turn(a))
    G = skull(HEAD, relief, 1.550, 1.805, angle=t)(u, v, False)
    k = 1 + np.random.default_rng(8).uniform(-0.05, 0.05, u.shape)
    k[:, -1] = k[:, 0]
    k[np.abs(turn(u)) < 0.9] = 1
    G[..., 0] = G[..., 0] * k + 0.008
    G[..., 1] *= k
    return G


def paint_head(u, v, P, N):
    x, z = P[..., 0] - 0.008, P[..., 2]
    front = P[..., 1] < -0.04
    p = paint_snow(u, v, P, N)
    ax = np.abs(x)
    p.put(front * sm(1.2, 0.8, np.hypot((ax - 0.058) / 0.031, (z - 1.703 - 0.35 * (ax - 0.058)) / 0.021)) * sm(0.004, -0.004, z - 1.712 - 0.45 * (ax - 0.058)), COAL, 0.95)
    return p.put(front * sm(0.009, 0.004, np.abs(z - 1.644 + 0.10 * x + 2.2 * x * x)) * sm(0.082, 0.072, ax), COAL, 0.9)


M.add('head', planes(HEAD_U, HEAD_V, head_grid()), HEAD_U, HEAD_V, (76, 60), paint_head, bc.rigid('head'), ao=0.3)
M.add('nose', tube([(0.008, -0.120, 1.686), (0.014, -0.190, 1.696), (0.000, -0.235, 1.680), (0.022, -0.300, 1.640)],
                   [(0.029, 0.027), (0.023, 0.022), (0.016, 0.015), (0.001, 0.001)], (0, 0, 1)), 4, 3, (14, 14), faceted(THORN), bc.rigid('head'), ao=0.3)

# ---- the beard: five icicles
for i, (x, y, z, dx, dy, length, r) in enumerate([(0.008, -0.142, 1.622, 0.010, -0.180, 0.330, 0.046), (-0.062, -0.128, 1.624, -0.030, -0.172, 0.210, 0.038), (0.080, -0.124, 1.624, 0.040, -0.172, 0.250, 0.040),
                                                  (-0.118, -0.062, 1.632, -0.080, -0.150, 0.140, 0.032), (0.132, -0.056, 1.632, 0.090, -0.145, 0.120, 0.032)]):
    M.add(f'icicle{i}', tube([(x, y, z), (x + dx * 0.4, y + dy * 0.74, z - length * 0.36), (x + dx, y + dy, z - length)], [(r, r), (r * 0.74, r * 0.74), (0.001, 0.001)], (0, 1, 0)), 4, 2, (10, 16),
          lambda u, v, P, N: facet_light(Paint(u.shape, ICE).put(np.cos(u * 2 * PI) > 0, ICE_DEEP), N, 0.8), bc.rigid('head'), ao=0.2)

# ---- the crown: a low ring of broken ice, leaning back
CROWN_N = 14


def crown_grid():
    us = np.linspace(0, 1, CROWN_N + 1)
    t = turn(us)
    peak = np.array([0.6, 0.1, 1.0, 0.1, 0.75, 0.05, 0.85, 0.15, 0.8, 0.0, 1.0, 0.1, 0.55, 0.05, 0.6])
    back = 0.5 - 0.5 * np.cos(t)
    base = ring(t, 0.166, 0.172, 0.000, 1.730 - 0.020 * back) + np.array([0.008, 0, 0])
    flare = 0.012 + 0.058 * peak
    rim = ring(t, 0.166 + flare, 0.166 + flare + 0.07 * back, 0.010, 1.766 + 0.072 * peak - 0.020 * back) + np.array([0.008, 0, 0])
    return us, np.stack([base, rim])


CROWN_U, CROWN = crown_grid()
M.add('crown', planes(CROWN_U, [0, 1], CROWN), CROWN_U, 1, (60, 16),
      lambda u, v, P, N: facet_light(Paint(u.shape, 0x86c4e2).put(sm(0.1, 0.8, v), 0xd8f4fc), N, 0.2), bc.rigid('head'), ao=0.3)

# ---- the coat (Team): sleeveless, open in front over the snow, pinched between the balls
COAT = profile([(0.42, 0.450, 0.430, 0.030), (0.62, 0.425, 0.395, 0.010), (0.82, 0.395, 0.360, 0.0), (0.98, 0.325, 0.285, 0.0), (1.08, 0.235, 0.215, 0.0), (1.28, 0.262, 0.240, 0.0), (1.42, 0.240, 0.215, 0.0), (1.54, 0.150, 0.130, 0.010)])
COAT_Z = [1.54, 1.42, 1.28, 1.09, 0.90, 0.70, 0.44]
COAT_U, COAT_V = np.linspace(0, 1, 13), np.linspace(0, 1, 7)


def coat_grid():
    G = []
    for j, z in enumerate(COAT_Z):
        gap = np.interp(z, [0.46, 0.80, 1.08, 1.30, 1.54], [0.95, 0.80, 0.62, 0.72, 0.60])
        t = gap + COAT_U * (2 * PI - 2 * gap)
        z = z - (0.13, 0.09, 0.03, 0, 0, 0, 0)[j] * np.sin(t) ** 4  # the armholes
        rx, ry, y0 = COAT(z)
        fold = (np.arange(13) % 2 - 0.5) * 0.050 * sm(1.0, 0.5, z)
        hem = np.where(np.arange(13) % 2, 0.0, 0.15) * (j == 6)
        G.append(ring(t, rx + fold, ry + fold, y0, z + hem))
    return np.array(G)


def paint_coat(u, v, P, N):
    return facet_light(Paint(u.shape, 0xc8c8c8), N, 1.3).mul(1.02 - 0.22 * sm(0.45, 1.0, v))


M.add('coat', planes(COAT_U, COAT_V, coat_grid()), COAT_U, COAT_V, (100, 76), paint_coat, lambda p: hang(p) if p.z < 1.0 else bc.trunk_weights(p), closed=False, team=True,
      axis=lambda P: np.array([0, 0, 0.95]))

# ---- the scarf (Team): one huge roll, a tail in front and one flying behind


def scarf(u, v, fine):
    t, a = turn(u), (v + 0.1) * 2 * PI
    fat = 1 + 0.14 * np.cos(2 * t + 1)
    r = 0.160 + 0.080 * fat * np.cos(a)
    return ring(t, r * 1.12, r, 0.004, 1.512 + 0.022 * np.sin(t) - 0.022 + 0.058 * (0.5 - 0.5 * np.cos(t)) + 0.072 * fat * np.sin(a))


def paint_scarf(u, v, P, N):
    return facet_light(Paint(u.shape, 0xf0f0f0), N, 1.5)


SCARF_W = lambda p: {'spine': 1.0}
S_U, S_V = np.linspace(0, 1, 11), np.linspace(0, 1, 6)
M.add('scarf', planes(S_U, S_V, scarf(*np.meshgrid(S_U, S_V), False)), S_U, S_V, (64, 28), paint_scarf, SCARF_W, team=True, ao=0.7,
      axis=lambda P: P.mean(0, keepdims=True))
M.add('tail_front', tube([(-0.085, -0.175, 1.470), (-0.105, -0.232, 1.380), (-0.095, -0.238, 1.200), (-0.115, -0.318, 0.930), (-0.130, -0.350, 0.660)],
                         [(0.045, 0.030), (0.058, 0.020), (0.062, 0.016), (0.074, 0.016), (0.088, 0.012)], (0, 1, 0)), 4, 4, (24, 44), paint_scarf,
      lambda p: hang(p) if p.z < 1.0 else bc.trunk_weights(p), team=True)
M.add('tail_back', tube([(0.050, 0.160, 1.530), (0.080, 0.300, 1.460), (0.110, 0.390, 1.290), (0.160, 0.460, 1.090), (0.230, 0.600, 0.930)],
                        [(0.045, 0.030), (0.060, 0.022), (0.070, 0.016), (0.080, 0.014), (0.090, 0.010)], (0, 1, 0.4)), 4, 3, (24, 40), paint_scarf, SCARF_W, team=True)

# ---- legs and feet: packed snow, greyer toward the ground


def paint_slush(u, v, P, N):
    return paint_snow(u, v, P, N).put(sm(0.75, 0.05, P[..., 2]), 0x5a6c84, 0.75)


M.add('leg', tube([(0.100, 0.010, 0.76), (0.100, 0.005, 0.64), (0.100, 0, 0.52), (0.100, 0.010, 0.30), (0.100, 0.004, 0.06)],
                  [(0.020, 0.020), (0.090, 0.092), (0.096, 0.102), (0.108, 0.114), (0.080, 0.090)], (0, 1, 0)), 6, [0, 0.22, 0.72, 1], (32, 44), paint_slush, bc.leg_weights, mirror=True)
FOOT_V = np.array([0, 0.10, 0.55, 0.92, 1.0])
FOOT = np.array([(0.100, 0.052, 0.001, 0.001), (0.080, 0.056, 0.078, 0.054), (-0.070, 0.058, 0.094, 0.056), (-0.185, 0.036, 0.082, 0.034), (-0.205, 0.030, 0.001, 0.001)])  # y, z, half width, half height


def foot(u, v, fine):
    y, z, w, h = (np.interp(v, FOOT_V, FOOT[:, i]) for i in range(4))
    a = u * 2 * PI + 0.25 * PI
    return xyz(0.108 + w * np.cos(a) * 1.2, y, z + h * np.clip(np.sin(a) * 1.35, -1, 1))


M.add('foot', foot, 6, FOOT_V, (28, 24), paint_slush, bc.foot_weights, mirror=True)

# ---- arms: snow to below the elbow, then a bare black branch


def paint_arm(u, v, P, N):
    return paint_snow(u, v, P, N).put(v > 0.70, WOOD)


ARM_V = [0, 0.045, 0.14, 0.48, 0.66, 0.74, 1.0]
ARM_R = np.array([(0.001, 0.001), (0.070, 0.070), (0.098, 0.096), (0.074, 0.074), (0.086, 0.084), (0.028, 0.028), (0.022, 0.020)])


def shoulder_ball(p):
    """No chest in it: the round shoulder turns in its place, in the coat's armhole."""
    fore = bc.smooth(0.44, 0.56, p.x)
    return {'upperArm_L': 1 - fore, 'forearm_L': fore}


def arm(u, v, fine):
    across, up = (np.interp(v, ARM_V, ARM_R[:, i]) for i in (0, 1))
    return xyz(0.115 + 0.67 * v, across * np.cos(u * 2 * PI), 1.518 + up * np.sin(u * 2 * PI))


M.add('arm', arm, 5, ARM_V, (28, 52), paint_arm, shoulder_ball, mirror=True, ao=0.4)
M.mitts(faceted(WOOD))

# ---- what the battlefield left in him: a snapped sword in his back


def stuck(name, start, end, rows, sides, size, weights, marks, ref=(0, 1, 0)):
    """A straight stick from `start` to `end`; `rows`: (v, half width, half depth); `marks`: (from v, colour)."""
    A, B = np.array(start, float), np.array(end, float)
    a = (B - A) / np.linalg.norm(B - A)
    w = np.array(ref, float) - a * (a @ np.array(ref, float))
    w = w / np.linalg.norm(w)
    s = np.cross(w, a)
    R = np.array(rows)

    def fn(u, v, fine):
        g = u * 2 * PI
        return A + (B - A) * v[..., None] + s * (np.interp(v, R[:, 0], R[:, 1]) * np.cos(g))[..., None] + w * (np.interp(v, R[:, 0], R[:, 2]) * np.sin(g))[..., None]

    def paint(u, v, P, N):
        p = Paint(u.shape, marks[0][1])
        for at, colour in marks[1:]:
            p.put(v > at, colour)
        return facet_light(p, N)

    M.add(name, fn, sides, R[:, 0], size, paint, weights, ao=0.4)


SPINE = lambda p: {'spine': 1.0}
stuck('sword', (-0.08, 0.12, 1.30), (-0.40, 0.42, 1.75), [(0, 0.055, 0.013), (0.60, 0.055, 0.013), (0.61, 0.150, 0.026), (0.68, 0.150, 0.026), (0.69, 0.025, 0.025), (1.0, 0.038, 0.033)],
      4, (20, 32), SPINE, [(0, IRON), (0.59, COAL), (0.69, WOOD)])

result = M.finish()
