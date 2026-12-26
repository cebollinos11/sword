"""
Generates the Asturian Body, made as a PlayStation character (Metal Gear Solid's level of detail): a broad mountain man of Asturias
wearing the bear that killed the king, its head for a hood and its hide over his shoulders, on a Team-coloured woollen tunic.

    python art/build_asturian_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('asturian_psx', ps1=True)

SKIN, SKIN_SHADE = 0xc99a78, 0x8a5a44
FUR, FUR_LIGHT, DARK = 0x5e4230, 0x94704e, 0x281c18
CREAM, OAK, LEATHER = 0xd8ccb0, 0x9a6c40, 0x3a2820


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


# ---- the woollen tunic (Team colour), shoulders to knee in one skin
TUNIC = profile([  # z: half width, half depth, y of the middle
    (0.53, 0.285, 0.240, 0.010), (0.72, 0.250, 0.208, 0.004), (0.95, 0.200, 0.165, -0.004), (1.04, 0.186, 0.152, -0.008), (1.14, 0.196, 0.162, -0.014),
    (1.28, 0.220, 0.162, -0.004), (1.42, 0.232, 0.140, 0.004), (1.52, 0.185, 0.110, 0.012), (1.575, 0.090, 0.080, 0.012), (1.61, 0.070, 0.070, 0.010)])
TUNIC_Z = np.array([0.53, 0.70, 0.88, 1.00, 1.09, 1.27, 1.42, 1.52, 1.575, 1.61])


def skirt_weights(p):
    """To the knee only, so it goes with the thighs and less with the shins: a bent knee stays under it. Behind it hangs freer."""
    back = bc.smooth(-0.05, 0.16, p.y)
    return bc.drape_weights(p, bottom=0.80, shins=0.30 + 0.25 * back, amount=0.96 - 0.22 * back)


def tunic(u, v, fine):
    z = 0.53 + v * 1.08
    fold = 0.012 * sm(0.95, 0.5, z) * np.cos(5 * 2 * PI * u)
    rx, ry, y0 = TUNIC(z)
    return ring(turn(u), rx + fold, ry + fold, y0, z)


def paint_tunic(u, v, P, N):
    p = Paint(u.shape, TEAM)
    p.mul(1 + 0.07 * sm(1.0, 0.7, P[..., 2]) * np.cos(5 * 2 * PI * u))
    return p.mul(1 - 0.25 * sm(0.85, 0.50, P[..., 2]))


M.add('tunic', tunic, 10, (TUNIC_Z - 0.53) / 1.08, (96, 92), paint_tunic, skirt_weights, team=True)


def belt(u, v, fine):
    z = 1.00 + 0.09 * v
    rx, ry, y0 = TUNIC(z)
    out = -0.006 + 0.026 * np.sin(PI * np.clip(v, 0, 1)) ** 0.5
    return ring(turn(u), rx + out, ry + out, y0, z)


M.add('belt', belt, 10, [0, 0.15, 0.85, 1], (60, 12), flat(LEATHER), skirt_weights)

# ---- arms: short sleeves (Team colour), bare thick forearms
M.add('sleeve', tube([(0.12, 0.006, 1.485), (0.20, 0, 1.505), (0.32, 0, 1.52), (0.45, 0, 1.52)],
                     [(0.060, 0.060), (0.066, 0.062), (0.063, 0.060), (0.068, 0.066)], (0, 0, 1)), 6, 3, (30, 30), flat(TEAM), arm_weights, mirror=True, team=True)
M.add('forearm', tube([(0.36, 0, 1.52), (0.48, 0, 1.52), (0.58, 0, 1.52), (0.70, 0, 1.522), (0.775, 0, 1.522)],
                      [(0.050, 0.050), (0.049, 0.047), (0.058, 0.053), (0.038, 0.036), (0.030, 0.026)], (0, 0, 1)), 6, [0, 0.28, 0.53, 1], (30, 36), flat(SKIN), arm_weights, mirror=True)
M.mitts(flat(SKIN))

# ---- legs: cream leggings, wooden clogs with a raised toe
M.add('leg', tube([(0.105, 0, 0.70), (0.105, -0.002, 0.55), (0.105, 0.006, 0.44), (0.105, 0.014, 0.33), (0.1, 0.006, 0.07)],
                  [(0.072, 0.070), (0.063, 0.062), (0.062, 0.066), (0.073, 0.080), (0.045, 0.048)], (0, 1, 0)), 6, 4, (28, 44), flat(CREAM), bc.leg_weights, mirror=True)
M.add('clog', tube([(0.1, 0.078, 0.055), (0.1, 0.055, 0.056), (0.102, -0.050, 0.056), (0.106, -0.150, 0.040), (0.108, -0.225, 0.075)],
                   [(0.0, 0.0), (0.050, 0.056), (0.056, 0.054), (0.056, 0.038), (0.0, 0.0)], (0, 0, 1), sup=3), 6, [0, 0.12, 0.5, 0.82, 1], (28, 28), flat(OAK), bc.foot_weights, mirror=True)

# ---- the man's head, low under the muzzle
HEAD = [  # z: half width, front, back
    (1.548, 0.045, 0.062, 0.040), (1.570, 0.062, 0.090, 0.060), (1.610, 0.078, 0.095, 0.080), (1.665, 0.084, 0.092, 0.090), (1.720, 0.084, 0.092, 0.090), (1.775, 0.070, 0.070, 0.080)]
HEAD_Z = np.array([1.548, 1.570, 1.608, 1.628, 1.650, 1.679, 1.704, 1.775])


def relief(ax, z, front, fine):
    return (0.028 * gauss(ax, 0.017) * sm(1.704, 1.645, z) * sm(1.615, 1.633, z) - 0.010 * gauss(ax - 0.034, 0.018) * gauss(z - 1.679, 0.014)
            + 0.008 * gauss(z - 1.709, 0.014))


def paint_head(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < -0.03
    p = Paint(u.shape, SKIN)
    p.put(front * gauss(x - 0.036, 0.018) * gauss(z - 1.679 + 0.10 * (x - 0.036), 0.0080), 0x3a2620, 0.85)
    p.put(front * gauss(x - 0.036, 0.007) * gauss(z - 1.677, 0.0042), 0x7c8a78, 0.8)
    return p.put(front * gauss(z - 1.7035 + 0.12 * (x - 0.036), 0.0060) * sm(0.010, 0.020, x) * sm(0.068, 0.054, x), DARK, 0.8)


M.add('head', skull(HEAD, relief, 1.548, 1.775), 12, (HEAD_Z - 1.548) / 0.227, (80, 64), paint_head, bc.rigid('head'), ao=0.10)
M.add('moustache', tube([(-0.092, -0.095, 1.520), (-0.074, -0.106, 1.594), (0, -0.112, 1.630), (0.074, -0.106, 1.594), (0.092, -0.095, 1.520)],
                        [(0.001, 0.001), (0.018, 0.024), (0.020, 0.018), (0.018, 0.024), (0.001, 0.001)], (0, 0, 1)), 4, 6, (40, 16), flat(DARK), bc.rigid('head'), ao=0.3)

# ---- the bear's head: one solid from the nape to the nose
BEAR = profile([  # y: half width, top, bottom
    (-0.315, 0.0, 1.770, 1.770), (-0.312, 0.040, 1.795, 1.735), (-0.285, 0.056, 1.800, 1.714), (-0.170, 0.064, 1.794, 1.706), (-0.122, 0.080, 1.802, 1.706), (-0.092, 0.142, 1.828, 1.706),
    (0.000, 0.160, 1.838, 1.660), (0.120, 0.130, 1.822, 1.630), (0.185, 0.0, 1.730, 1.730)])
BEAR_Y = np.array([-0.315, -0.312, -0.285, -0.170, -0.122, -0.092, 0.000, 0.120, 0.185])


def bear(u, v, fine):
    y = -0.315 + 0.500 * v
    w, top, low = BEAR(y)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    q = (np.abs(c) ** 2.8 + np.abs(s) ** 2.8) ** (-1 / 2.8)
    return xyz(w * c * q, y, (top + low) / 2 + (top - low) / 2 * s * q)


def paint_bear(u, v, P, N):
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    p = Paint(u.shape, FUR)
    p.put(sm(-0.122, -0.135, y), FUR_LIGHT)
    p.put(y < -0.292, DARK)
    return p.put(gauss(x - 0.108, 0.018) * gauss(z - 1.785, 0.014) * (y < -0.09), DARK, 0.95)


M.add('bear', bear, 8, (BEAR_Y + 0.315) / 0.500, (64, 56), paint_bear, bc.rigid('head'), ao=0.5)
M.add('bear ear', tube([(0.110, 0.010, 1.770), (0.165, 0.010, 1.790), (0.212, 0.010, 1.800)], [(0.012, 0.034), (0.024, 0.048), (0.003, 0.022)], (0, 0, 1)),
      6, [0, 0.55, 1], (24, 20), lambda u, v, P, N: Paint(u.shape, FUR).put(gauss(np.hypot(P[..., 0] - 0.170, P[..., 2] - 1.792), 0.020) * (P[..., 1] < 0.01), DARK, 0.6), bc.rigid('head'), mirror=True, ao=0.4)
M.add('fang', tube([(0.050, -0.272, 1.728), (0.054, -0.277, 1.690)], [(0.013, 0.013), (0.001, 0.001)], (0, 1, 0)), 4, 1, (8, 10), flat(CREAM), bc.rigid('head'), mirror=True, ao=0)

# ---- the hide: from under the bear's skull over his shoulders, open in front, its edge cut in big points
S = [0, 0.25, 0.5, 0.75, 1]  # from the front edge (0) over the shoulder (0.5) to the middle of the back (1)
ROWS = [
    [(0.106, -0.060, 1.765), (0.125, -0.030, 1.770), (0.130, 0.030, 1.775), (0.095, 0.100, 1.770), (0, 0.130, 1.760)],
    [(0.092, -0.105, 1.625), (0.122, -0.060, 1.665), (0.138, 0.030, 1.690), (0.105, 0.115, 1.680), (0, 0.145, 1.670)],
    [(0.070, -0.190, 1.550), (0.200, -0.170, 1.640), (0.300, 0.010, 1.740), (0.200, 0.180, 1.650), (0, 0.210, 1.600)],
    [(0.105, -0.225, 1.430), (0.265, -0.215, 1.520), (0.430, 0.010, 1.690), (0.280, 0.225, 1.460), (0, 0.255, 1.400)],
    [(0.150, -0.225, 1.260), (0.310, -0.225, 1.370), (0.520, 0.010, 1.600), (0.330, 0.270, 1.250), (0, 0.290, 1.130)]]
HALF = 10  # columns from the front edge to the middle of the back


def hide_grid():
    s = np.linspace(0, 1, HALF + 1)
    G = np.array([PchipInterpolator(S, np.array(r))(s) for r in ROWS])
    tip = np.arange(HALF + 1) % 2 == 0
    G[4, ~tip] = G[3, ~tip] * 0.85 + G[4, ~tip] * 0.15
    G[4, tip] += (G[4, tip] - G[3, tip]) * np.linspace(-0.15, 0.3, tip.sum())[:, None]
    right = G[:, :-1][:, ::-1] * [-1, 1, 1]
    return np.concatenate([G, right], 1)


GRID = hide_grid()


def hide(u, v, fine):
    a, b = np.clip(u, 0, 1) * (GRID.shape[1] - 1), np.clip(v, 0, 1) * (GRID.shape[0] - 1)
    i, j = np.minimum(a.astype(int), GRID.shape[1] - 2), np.minimum(b.astype(int), GRID.shape[0] - 2)
    f, g = (a - i)[..., None], (b - j)[..., None]
    return (GRID[j, i] * (1 - f) + GRID[j, i + 1] * f) * (1 - g) + (GRID[j + 1, i] * (1 - f) + GRID[j + 1, i + 1] * f) * g


def hide_weights(p):
    side = 'L' if p.x > 0 else 'R'
    arm = bc.smooth(0.13, 0.30, abs(p.x)) * bc.smooth(1.22, 1.50, p.z)
    return bc.blend(bc.trunk_weights(p, neck=(1.58, 1.68)), {f'upperArm_{side}': 1}, arm)


M.add('hide', hide, GRID.shape[1] - 1, 4, (100, 60), lambda u, v, P, N: Paint(u.shape, FUR).mul(0.72 + 0.28 * sm(0.25, 0.45, v)).put(sm(0.62, 1.0, v), FUR_LIGHT, 0.6), hide_weights, closed=False, axis=lambda P: np.array([0, 0.01, 1.45]))

result = M.finish()
