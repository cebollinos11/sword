"""
Generates the Goblin Body, "the Looter", made as a PlayStation character (Metal Gear Solid's level of detail): a sly thief with
enormous drooping ears and a long nose, sunk into the turned-up collar of a dead officer's Team-coloured greatcoat, far too big for him.

    python art/build_goblin_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py. He is drawn at Size 0.7 in the Delver, so his shapes are bold.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('goblin_psx', ps1=True)

SKIN, SKIN_DARK, INNER_EAR = 0x83914a, 0x3c4224, 0xa3785a
CREAM, BROWN, SACKING, TOOTH = 0xc0b28e, 0x5f4530, 0x9a7c50, 0xd8cda4
head_only = bc.rigid('head')


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


def table(rows):
    """Rows of (t, a, b, ...) joined by straight lines: a harder outline than `profile`."""
    R = np.array(rows, float)
    return lambda t: [np.interp(t, R[:, 0], R[:, i]) for i in range(1, R.shape[1])]


# ---- the greatcoat (Team colour): open in front, its hem in rags, parted behind
COAT = profile([  # z: half width, front depth, back depth, half the angle it stands open at in front (degrees)
    (0.16, 0.415, 0.300, 0.375, 52), (0.60, 0.318, 0.255, 0.265, 45), (0.85, 0.282, 0.245, 0.225, 41), (1.05, 0.258, 0.240, 0.205, 40),
    (1.20, 0.246, 0.220, 0.208, 36), (1.34, 0.236, 0.184, 0.236, 30), (1.44, 0.210, 0.146, 0.240, 26), (1.51, 0.160, 0.118, 0.190, 26)])
COAT_Z = np.array([0.16, 0.42, 0.70, 1.02, 1.22, 1.40, 1.51])
RAGS = np.array([0.02, 0.12, 0.0, 0.10, 0.0, 0.13, 0.02, 0.34, 0.02, 0.10, 0.0, 0.15, 0.0, 0.09, 0.02])
COAT_U = np.linspace(0, 1, len(RAGS))


def coat(u, v, fine):
    z = 0.16 + v * 1.35
    rx, rf, rb, op = COAT(z)
    op = np.radians(op)
    t = op + u * (2 * PI - 2 * op)
    c = np.cos(t)
    skirt = sm(1.0, 0.3, z)
    d = 0.020 * skirt * np.cos(u * 14 * PI)
    return xyz((rx + d) * np.sin(t), -np.where(c > 0, rf + d, rb + d) * c, z + sm(0.60, 0.16, z) * np.interp(u, COAT_U, RAGS))


def paint_coat(u, v, P, N):
    return Paint(u.shape, TEAM).mul(0.95 + 0.07 * np.cos(u * 14 * PI)).mul(1 - 0.28 * sm(0.75, 0.15, P[..., 2]))


M.add('coat', coat, COAT_U, (COAT_Z - 0.16) / 1.35, (116, 84), paint_coat, robe_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 0.9]))

# ---- its collar: turned up behind his head, one side flopped lower
COLLAR = [  # heading, then from its foot inside, over the crest and down the outside
    (28, [(0.080, -0.115, 1.500), (0.125, -0.200, 1.560), (0.200, -0.262, 1.330)]),
    (62, [(0.110, -0.075, 1.530), (0.225, -0.170, 1.655), (0.300, -0.215, 1.440)]),
    (95, [(0.115, 0.010, 1.540), (0.245, 0.010, 1.680), (0.345, 0.010, 1.510)]),
    (135, [(0.090, 0.090, 1.550), (0.225, 0.205, 1.800), (0.290, 0.270, 1.480)]),
    (180, [(0.0, 0.125, 1.555), (0.0, 0.235, 1.745), (0.0, 0.325, 1.420)])]
_rows = [r for _, r in COLLAR] + [[(-x, y, z - 0.035 * (k > 0) * (i > 0)) for i, (x, y, z) in enumerate(r)] for k, (_, r) in reversed(list(enumerate(COLLAR[:-1], 1)))]
_rows = np.array(_rows, float)
COLLAR_V = [0, 0.45, 1.0]


def collar(u, v, fine):
    k = np.linspace(0, 1, len(_rows))
    at = [np.stack([np.interp(u, k, _rows[:, j, i]) for i in range(3)], -1) for j in range(3)]
    a, b = np.clip(v / 0.45, 0, 1)[..., None], np.clip((v - 0.45) / 0.55, 0, 1)[..., None]
    return np.where(v[..., None] < 0.45, at[0] * (1 - a) + at[1] * a, at[1] * (1 - b) + at[2] * b)


def paint_collar(u, v, P, N):
    return Paint(u.shape, TEAM_LIGHT).mul(np.where(v < 0.45, 0.50, 0.92))


def collar_weights(p):
    side = 'L' if p.x > 0 else 'R'
    return bc.blend(bc.trunk_weights(p, neck=(3, 4)), {f'upperArm_{side}': 1}, bc.smooth(0.23, 0.36, abs(p.x)) * bc.smooth(1.63, 1.52, p.z) * 0.6)


M.add('collar', collar, 8, COLLAR_V, (84, 34), paint_collar, collar_weights, closed=False, team=True,
      axis=lambda P: np.stack([P[..., 0] * 0.74, P[..., 1] * 0.74, 0 * P[..., 0] + 1.48], -1))

# ---- its sleeves, with great turned-back cuffs
SLEEVE = table([  # x: across, up and down, height of the middle
    (0.10, 0.050, 0.040, 1.465), (0.22, 0.104, 0.098, 1.500), (0.50, 0.080, 0.080, 1.515), (0.575, 0.078, 0.080, 1.512),
    (0.585, 0.108, 0.112, 1.512), (0.715, 0.122, 0.132, 1.505), (0.722, 0.030, 0.030, 1.520)])
SLEEVE_X = np.array([0.10, 0.22, 0.50, 0.575, 0.585, 0.715, 0.722])


def sleeve(u, v, fine):
    x = np.interp(v, np.linspace(0, 1, len(SLEEVE_X)), SLEEVE_X)
    ry, rz, z = SLEEVE(x)
    a = u * 2 * PI
    return xyz(x, ry * np.cos(a), z + rz * np.sin(a))


M.add('sleeve', sleeve, 6, len(SLEEVE_X) - 1, (40, 50), lambda u, v, P, N: Paint(u.shape, TEAM).put(P[..., 0] > 0.58, TEAM_LIGHT, 0.6).put(P[..., 0] > 0.7155, 0x303030),
      arm_weights, mirror=True, team=True)

# ---- a dirty shirt over a pot belly
SHIRT = profile([(0.90, 0.215, 0.215), (1.02, 0.245, 0.275), (1.12, 0.245, 0.290), (1.28, 0.215, 0.215), (1.44, 0.175, 0.130), (1.56, 0.100, 0.085)])


def shirt(u, v, fine):
    z = 0.90 + v * 0.66
    t = (u - 0.5) * np.radians(170)
    rx, ry = SHIRT(z)
    keep = COAT(z)[1] - 0.030  # out between the coat's edges, never under them
    ry = np.minimum(ry, keep) + np.maximum(ry - keep, 0) * sm(0.70, 0.2, np.abs(t))
    return xyz(np.minimum(rx, COAT(z)[0] - 0.02) * np.sin(t), -ry * np.cos(t), z)


M.add('shirt', shirt, 6, [0, 0.18, 0.34, 0.58, 0.82, 1.0], (48, 44), lambda u, v, P, N: Paint(u.shape, CREAM).mul(1 - 0.22 * sm(1.1, 0.92, P[..., 2])),
      robe_weights, closed=False, axis=lambda P: np.array([0, 0.1, 1.2]))

# ---- baggy breeches, the crotch at his knees
BREECHES = profile([(0.44, 0.001, 0.001, 0.0), (0.50, 0.215, 0.140, -0.015), (0.72, 0.240, 0.170, -0.040), (0.92, 0.225, 0.172, -0.055), (1.00, 0.195, 0.150, -0.040)])


def breeches(u, v, fine):
    z = 0.44 + v * 0.56
    return ring(turn(u), *BREECHES(z), z)


M.add('breeches', breeches, 10, [0, 0.14, 0.5, 0.86, 1.0], (54, 34), lambda u, v, P, N: Paint(u.shape, BROWN).mul(1 - 0.25 * gauss(P[..., 0], 0.03) * sm(0.8, 0.5, P[..., 2])), robe_weights)
LEG = table([(0.05, 0.050, 0.050), (0.26, 0.054, 0.056), (0.275, 0.090, 0.092), (0.45, 0.118, 0.122), (0.60, 0.001, 0.001)])
LEG_Z = np.array([0.05, 0.26, 0.275, 0.45, 0.60])


def leg(u, v, fine):
    z = np.interp(v, np.linspace(0, 1, 5), LEG_Z)
    rx, ry = LEG(z)
    return ring(turn(u), rx, ry, 0.004, z) + np.array([0.112, 0, 0])


M.add('leg', leg, 6, 4, (32, 36), lambda u, v, P, N: Paint(u.shape, SKIN).put(P[..., 2] > 0.265, BROWN), lambda p: bc.blend(bc.leg_weights(p), robe_weights(p), bc.smooth(0.30, 0.44, p.z)), mirror=True)

# ---- big bare feet, three clawed toes
M.add('foot', tube([(0.110, 0.080, 0.030), (0.110, 0.030, 0.050), (0.114, -0.060, 0.046), (0.120, -0.150, 0.026)],
                   [(0.004, 0.004), (0.050, 0.048), (0.064, 0.044), (0.082, 0.022)], (0, 0, 1), sup=3), 6, 3, (26, 24), flat(SKIN), bc.foot_weights, mirror=True)
for i, (x0, x1, y1) in enumerate([(0.062, 0.030, -0.265), (0.120, 0.124, -0.300), (0.176, 0.212, -0.260)]):
    M.add(f'toe{i}', tube([(x0, -0.125, 0.026), ((x0 * 0.35 + x1 * 0.65), y1 * 0.72 - 0.035, 0.030), (x1, y1, 0.004)], [(0.029, 0.022), (0.025, 0.020), (0.001, 0.001)], (0, 0, 1)), 4, 2,
          (12, 16), lambda u, v, P, N: Paint(u.shape, SKIN).put(v > 0.68, SKIN_DARK), bc.foot_weights, mirror=True)

# ---- big hands closed on the grip, the nails dark
FIST = [(0.735, 0, 1.522), (0.780, 0, 1.552), (0.822, 0, 1.562), (0.860, 0, 1.532), (0.848, 0, 1.494), (0.808, 0, 1.480)]
M.add('mitt', tube(FIST, [(0.032, 0.028), (0.054, 0.024), (0.060, 0.021), (0.056, 0.019), (0.050, 0.016), (0.040, 0.004)], (0, 0, 1), sup=4), 6, 5, (30, 40),
      lambda u, v, P, N: Paint(u.shape, SKIN).put(v > 0.80, SKIN_DARK), bc.rigid('hand_L'), mirror=True)
M.add('thumb', tube([(0.772, -0.040, 1.540), (0.798, -0.072, 1.508), (0.832, -0.060, 1.478)], [(0.019, 0.018), (0.018, 0.016), (0.002, 0.002)], (0, 1, 0.3)), 4, 2, (12, 16),
      lambda u, v, P, N: Paint(u.shape, SKIN).put(v > 0.72, SKIN_DARK), bc.rigid('hand_L'), mirror=True)

# ---- head: wide and low, a heavy brow, a narrow jutting chin
HEAD = table([  # z: half width, front, back, y of the middle
    (1.505, 0.020, 0.030, 0.030, -0.075), (1.535, 0.056, 0.080, 0.070, -0.050), (1.585, 0.122, 0.118, 0.105, -0.020), (1.640, 0.186, 0.118, 0.130, 0.0),
    (1.700, 0.176, 0.108, 0.142, 0.0), (1.755, 0.142, 0.092, 0.135, 0.004), (1.792, 0.080, 0.050, 0.085, 0.014), (1.804, 0.004, 0.004, 0.004, 0.014)])
HEAD_Z = np.array([1.505, 1.535, 1.572, 1.605, 1.640, 1.677, 1.714, 1.755, 1.792, 1.804])


def head(u, v, fine):
    z = 1.505 + v * 0.299
    w, f, b, y0 = HEAD(z)
    t = face_angle(u)
    c = np.cos(t)
    x = w * np.sin(t)
    ax = np.abs(x)
    d = 0.030 * gauss(z - 1.716 + 0.018 * gauss(ax, 0.05), 0.018) * sm(0.150, 0.09, ax)  # the brow
    d = d - 0.014 * gauss(ax - 0.068, 0.040) * gauss(z - 1.682, 0.020)
    d = d + 0.018 * gauss(ax - 0.105, 0.035) * gauss(z - 1.645, 0.022)  # cheeks
    d = d + 0.018 * gauss(ax, 0.075) * gauss(z - 1.598, 0.030) + 0.020 * gauss(ax, 0.045) * gauss(z - 1.540, 0.020)  # muzzle, chin
    return xyz(x, y0 - np.where(c > 0, f, b) * c - d * sm(0, 0.45, c), z)


def mouth_z(x):
    """The line of his smirk: up at the corners, further on his left."""
    return 1.580 + 2.6 * x * x + 0.10 * x


def paint_head(u, v, P, N):
    """Two yellow smudges, and the line of the mouth."""
    x, z = P[..., 0], P[..., 2]
    ax, front = np.abs(x), P[..., 1] < -0.03
    p = Paint(u.shape, SKIN)
    lid = z - 1.683 - 0.32 * (ax - 0.074)  # slanted down to the nose: sly
    p.put(front * gauss(ax - 0.074, 0.038) * gauss(lid - 0.002, 0.0165), SKIN_DARK, 0.95)
    p.put(front * sm(1.15, 0.75, np.hypot((ax - 0.074) / 0.027, lid / 0.0105)), 0xecc22c, 0.95)
    return p.put(front * gauss(z - mouth_z(x), 0.0055) * sm(0.108, 0.092, ax), 0x33301f, 0.9)


M.add('head', head, 12, (HEAD_Z - 1.505) / 0.299, (92, 72), paint_head, head_only, ao=0.2)
M.add('nose', tube([(0, -0.080, 1.688), (0, -0.180, 1.698), (0, -0.270, 1.668), (0, -0.300, 1.612), (0, -0.292, 1.590)], [(0.032, 0.026), (0.033, 0.028), (0.033, 0.034), (0.026, 0.026), (0.001, 0.001)], (1, 0, 0)), 5, [0, 0.27, 0.52, 0.78, 1.0],
      (26, 28), lambda u, v, P, N: Paint(u.shape, SKIN).put(sm(0.45, 1.0, v), INNER_EAR, 0.7), head_only, ao=0.2)
for i, (x, l) in enumerate([(0.074, 0.038), (-0.070, 0.028)]):
    z = mouth_z(x)
    M.add(f'tusk{i}', tube([(x, -0.118, z - 0.008), (x * 1.06, -0.140, z + l * 0.5), (x * 1.1, -0.136, z + l)], [(0.017, 0.014), (0.012, 0.010), (0.001, 0.001)], (0, -1, 0)), 4, 1, (8, 10), flat(TOOTH), head_only, ao=0.2)

# ---- enormous ears, out sideways and drooping
_ear = CubicSpline(np.linspace(0, 1, 5), np.array([(0.130, 0.015, 1.690), (0.270, 0.050, 1.748), (0.420, 0.095, 1.752), (0.550, 0.130, 1.690), (0.640, 0.150, 1.540)]))
EAR = table([  # v: above and below the path, thickness, how far it is cupped; the lower edge is scalloped like a bat's wing
    (0.0, 0.036, 0.046, 0.022, 0.0), (0.22, 0.076, 0.090, 0.014, 0.034), (0.42, 0.074, 0.185, 0.011, 0.036), (0.54, 0.066, 0.095, 0.009, 0.028), (0.70, 0.048, 0.130, 0.008, 0.016),
    (1.0, 0.001, 0.001, 0.001, 0.0)])


def ear(u, v, fine):
    c, a = _ear(v), _ear(v, 1)
    a = a / np.linalg.norm(a, axis=-1, keepdims=True)
    fwd = np.array([0.30, -1.0, 0.10])
    fwd = fwd - a * (a @ fwd)[..., None]
    fwd = fwd / np.linalg.norm(fwd, axis=-1, keepdims=True)
    up = np.cross(a, fwd)
    up = up * np.sign(up[..., 2:3])
    hi, lo, thick, cup = EAR(v)
    k, n = np.cos(u * 2 * PI), np.sin(u * 2 * PI)
    return c + up * (np.where(k > 0, hi, lo) * k)[..., None] + fwd * (thick * n - cup * (1 - k * k))[..., None]


M.add('ear', ear, 4, [0, 0.22, 0.42, 0.54, 0.70, 1.0], (48, 48),
      lambda u, v, P, N: Paint(u.shape, SKIN).put(sm(0.05, 0.12, u) * sm(0.45, 0.38, u) * sm(0.92, 0.80, v), INNER_EAR), head_only, mirror=True, ao=0.4)

# ---- the loot, on his left hip
SACK = robe_weights(Vector((0.29, -0.06, 0.90)))
M.add('sack', tube([(0.250, -0.085, 1.050), (0.270, -0.090, 0.990), (0.312, -0.100, 0.870), (0.310, -0.100, 0.750)], [(0.036, 0.034), (0.024, 0.024), (0.090, 0.085), (0.020, 0.020)], (0, 1, 0)), 6, [0, 0.3, 0.6, 0.85, 1],
      (26, 28), flat(SACKING), lambda p: SACK)

result = M.finish()
