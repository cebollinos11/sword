"""
Generates the Templar Body, "the Candle Knight", made as a PlayStation character (Metal Gear Solid's level of detail): a grim crusader
in a squat great helm that carries a ring of burning candles, with wide bell-shaped pauldrons and a long Team-coloured surcoat.

    python art/build_templar_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('templar_psx', ps1=True)  # nothing may rise above z 1.84, flames included

STEEL, STEEL_DARK, MAIL = 0x8a8d94, 0x666970, 0x44464d
IVORY, BRASS, LEATHER, FLAME = 0xe4dac0, 0xa88240, 0x4e3828, 0xf08a24


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


# ---- the surcoat's chest (Team colour), a plain darker cross before and behind
TRUNK = profile([  # z: half width, half depth, y of the middle
    (1.02, 0.166, 0.128, 0.0), (1.10, 0.158, 0.120, 0.0), (1.22, 0.178, 0.132, 0.0), (1.38, 0.216, 0.150, 0.0), (1.47, 0.206, 0.128, 0.004), (1.55, 0.110, 0.090, 0.008)])
TRUNK_V = [0, 0.32, 0.68, 0.85, 1.0]


def trunk(u, v, fine):
    z = 1.02 + v * 0.53
    return ring(turn(u), *TRUNK(z), z)


def paint_trunk(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    p = Paint(u.shape, TEAM)
    return p.put(((x < 0.032) & (z > 1.15) & (z < 1.48)) | ((x < 0.115) & (np.abs(z - 1.365) < 0.032)), TEAM_DARK)


M.add('trunk', trunk, 10, TRUNK_V, (88, 60), paint_trunk, bc.trunk_weights, team=True)
M.add('belt', lambda u, v, fine: ring(turn(u), 0.200 - 0.018 * v, 0.166 - 0.020 * v, 0.0, 1.050 + 0.070 * v),
      10, 1, (30, 8), flat(LEATHER), bc.trunk_weights)

# ---- the mail skirt, seen in the surcoat's open sides and under its hem
SKIRT = profile([(0.24, 0.285, 0.265, 0.018), (0.50, 0.240, 0.212, 0.010), (0.85, 0.182, 0.150, 0.002), (1.08, 0.150, 0.112, 0.0)])


def mail(u, v, fine):
    z = 1.08 - v * 0.73
    rx, ry, y0 = SKIRT(z)
    return ring(turn(u), rx, ry * 0.55, y0, z)  # flat before and behind, where the surcoat hides it


M.add('mail', mail, 10, [0, 0.30, 0.65, 1.0], (56, 40), lambda u, v, P, N: Paint(u.shape, MAIL).mul(1 - 0.25 * v), bc.drape_weights)

# ---- the surcoat's front and back


def panel(middle):
    def fn(u, v, fine):
        z = 1.09 - v * 0.82
        rx, ry, y0 = SKIRT(z)
        t = middle + (u - 0.5) * 2 * (1.32 - 0.24 * v)
        off = 0.012 + 0.022 * sm(0.0, 0.4, v)
        return ring(t, rx + off, ry + off, y0, z)
    return fn


def paint_panel(u, v, P, N):
    p = Paint(u.shape, TEAM)
    p.mul(0.95 + 0.07 * np.cos(4 * PI * u))
    return p.mul(1 - 0.28 * sm(0.45, 1.0, v))


for name, middle in (('front', 0.0), ('back', PI)):
    M.add(name, panel(middle), 6, [0, 0.12, 0.35, 0.65, 1.0], (60, 72), paint_panel, bc.drape_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 0.6]))

# ---- greaves and sabatons
M.add('leg', tube([(0.098, 0, 0.66), (0.1, 0.002, 0.50), (0.1, 0.012, 0.34), (0.1, 0.004, 0.08)], [(0.060, 0.062), (0.058, 0.062), (0.058, 0.064), (0.040, 0.046)], (0, 1, 0)),
      6, 3, (22, 34), flat(STEEL), bc.leg_weights, mirror=True)
M.add('boot', tube([(0.1, 0.070, 0.056), (0.1, 0.058, 0.056), (0.1, -0.050, 0.054), (0.1, -0.135, 0.030), (0.1, -0.200, 0.022)],
                   [(0.002, 0.002), (0.040, 0.052), (0.048, 0.052), (0.050, 0.028), (0.030, 0.016)], (0, 0, 1), sup=3), 6, 4, (24, 24), flat(STEEL_DARK), bc.foot_weights, mirror=True)

# ---- arms: mail sleeves, then steel gauntlets with a flared cuff
M.add('arm', tube([(0.12, 0.004, 1.500), (0.30, 0, 1.52), (0.50, 0, 1.52), (0.62, 0, 1.52)], [(0.036, 0.040), (0.050, 0.052), (0.046, 0.046), (0.042, 0.042)], (0, 0, 1)),
      6, 4, (24, 36), flat(MAIL), arm_weights, mirror=True)
M.add('cuff', tube([(0.575, 0, 1.52), (0.58, 0, 1.52), (0.70, 0, 1.52), (0.785, 0, 1.524)], [(0.040, 0.040), (0.066, 0.064), (0.042, 0.040), (0.032, 0.030)], (0, 0, 1)),
      6, [0, 0.25, 0.65, 1.0], (24, 28), flat(STEEL), wrist_weights, mirror=True)
M.mitts(flat(STEEL_DARK))

# ---- the pauldrons: great bells flaring wide of the arm, a brass lip round each
BELL = profile([(0.0, 0.085, 0.002, 0.002), (0.14, 0.130, 0.080, 0.095), (0.45, 0.250, 0.122, 0.145), (0.78, 0.345, 0.150, 0.150), (1.0, 0.400, 0.235, 0.215)])


def bell(u, v, fine):
    a = turn(u) + PI / 8  # a flat plane on top, not an edge
    x, up, out = BELL(v)
    c = np.cos(a)
    # its lower side, which lies against the ribs when the arm hangs, stays close to the arm
    return xyz(x - 0.05 * sm(0.2, -1, c) * v, out * np.sin(a), 1.525 + c * np.where(c > 0, up, np.minimum(up, 0.062 + 0.010 * v)))


def paint_bell(u, v, P, N):
    return Paint(u.shape, STEEL).mul(1.04 - 0.16 * v).put(v > 0.90, BRASS)


def bell_weights(p):
    return bc.blend({'upperArm_L': 1.0}, {'spine': 1.0}, 0.15 + 0.45 * bc.smooth(0.18, 0.09, p.x))


M.add('bell', bell, 8, [0, 0.14, 0.45, 0.78, 1.0], (60, 44), paint_bell, bell_weights, mirror=True, axis=lambda P: np.array([0.25, 0, 1.52]))

# ---- the mail collar the helm stands in
COLLAR = profile([(0.0, 0.085, 0.085, 0.004), (0.5, 0.150, 0.124, 0.006), (1.0, 0.212, 0.166, 0.006)])
M.add('collar', lambda u, v, fine: ring(turn(u), *COLLAR(v), 1.615 - 0.125 * v - 0.035 * v * np.abs(np.cos(turn(u)))), 10, 2, (44, 18), flat(MAIL), lambda p: {'spine': 1.0})

# ---- the great helm: flat planes to a keel in front, widening to a flat top, wax run down over one side
PLAN = np.array([  # u, x, y: half of the outline, from the back round to the front
    (0.00, 0.00, 0.98), (0.10, 0.62, 0.86), (0.20, 1.00, 0.30), (0.31, 0.96, -0.36), (0.42, 0.50, -0.86), (0.465, 0.15, -1.00), (0.466, 0.13, -1.09), (0.50, 0.00, -1.12)])
SIDE = np.array([  # v, z, size
    (0.00, 1.530, 0.82), (0.32, 1.605, 0.98), (0.66, 1.695, 1.10), (0.80, 1.735, 1.16), (0.82, 1.737, 1.10), (1.00, 1.738, 0.0)])
SIZE = (0.116, 0.130)
EYE = 1.668


def plan(u):
    k = 0.5 - np.abs(u - 0.5)
    return np.sign(0.5 - u) * -np.interp(k, PLAN[:, 0], PLAN[:, 1]), np.interp(k, PLAN[:, 0], PLAN[:, 2])


def helm(u, v, fine):
    x, y = plan(u)
    z, s = np.interp(v, SIDE[:, 0], SIDE[:, 1]), np.interp(v, SIDE[:, 0], SIDE[:, 2])
    return xyz(x * s * SIZE[0], y * s * SIZE[1] + 0.002, z - 0.030 * sm(0.3, 0.0, v) * sm(0.2, -1.0, y))


def paint_helm(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    front, wall = P[..., 1] < 0, v < 0.81
    p = Paint(u.shape, STEEL).put(~wall, STEEL_DARK)
    p.put(front & wall & ((np.abs(z - EYE) < 0.024) & (x < 0.112) | (x < 0.0185)), BRASS)
    slit = front & (np.abs(z - EYE) < 0.0115) & (x > 0.0185) & (x < 0.098)
    p.put(slit, 0x14110f)
    return p.put(slit * gauss(x - 0.048, 0.012) * gauss(z - EYE, 0.008), 0xf0801c)


HELM_U = np.concatenate([PLAN[:, 0], 1 - PLAN[-2::-1, 0]])
M.add('helm', helm, HELM_U, SIDE[:, 0], (100, 76), paint_helm, bc.rigid('head'), ao=0.35, axis=lambda P: np.array([0, 0, 1.64]))

# ---- the candles: five thick stubs of uneven height on the ledge, one flame each


def candle(t, top, r=0.034):
    x0, y0 = 0.126 * math.sin(t), -0.138 * math.cos(t)
    rows = np.array([(0.0, 1.708, r * 1.18), (0.45, top, r), (0.55, top - 0.004, 0.006), (0.75, top + 0.013, 0.0145), (1.0, top + 0.044, 0.0005)])

    def fn(u, v, fine):
        z, q = np.interp(v, rows[:, 0], rows[:, 1]), np.interp(v, rows[:, 0], rows[:, 2])
        a = turn(u) + t
        return xyz(x0 + q * np.sin(a), y0 - q * np.cos(a), z)
    return fn


def paint_candle(u, v, P, N):
    return Paint(u.shape, IVORY).put(v > 0.54, FLAME).put(sm(0.72, 0.58, v) * (v > 0.54), 0xffd880, 0.8)


for i, (t, top) in enumerate([(0.80, 1.772), (-0.62, 1.795), (2.0, 1.794), (-1.80, 1.764), (3.25, 1.782)]):
    M.add(f'candle{i}', candle(t, top), 5, [0, 0.45, 0.55, 0.75, 1.0], (16, 18), paint_candle, bc.rigid('head'), ao=0.2)


WAX_U = [0, 0.12, 0.17, 0.33, 0.40, 0.52, 0.58, 0.80, 1.0]


def wax(u, v, fine):
    """Wax run down the helm's left side: one sheet, two blunt drips."""
    k = 0.60 + 0.24 * u
    x, y = plan(k)
    drop = np.interp(u, WAX_U, [0.014, 0.022, 0.062, 0.062, 0.026, 0.026, 0.098, 0.098, 0.020])
    z = 1.742 - drop * v
    s = np.interp(z, SIDE[:4, 1], SIDE[:4, 2])
    return xyz(x * (s * SIZE[0] + 0.007), y * (s * SIZE[1] + 0.007) + 0.002, z)


M.add('wax', wax, WAX_U, 1, (20, 12), flat(IVORY), bc.rigid('head'), closed=False, ao=0.2, axis=lambda P: np.array([0, 0, 1.70]))

result = M.finish()
