"""
Generates the Duelist Body, made as a PlayStation character (Metal Gear Solid's level of detail): a masked swashbuckler in a tilted
cavalier hat with one giant plume, a Team-coloured half cape on her left shoulder, Team breeches and bucket-topped thigh boots.

    python art/build_duelist_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('duelist_psx', ps1=True)

SKIN, BLACK, HAIR = 0xdcb59c, 0x34313a, 0x3b2722
CREAM, BOOT, LINING = 0xe2d6bc, 0x75604f, 0x54443a


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


# ---- trunk: neck and a fitted black doublet that flares over the hips
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.91, 0.200, 0.160, 0.0), (1.01, 0.164, 0.126, 0.0), (1.13, 0.104, 0.082, 0.0), (1.26, 0.114, 0.090, 0.0), (1.39, 0.142, 0.102, 0.0),
    (1.48, 0.152, 0.084, 0.004), (1.535, 0.125, 0.062, 0.008), (1.565, 0.050, 0.046, 0.008), (1.66, 0.042, 0.044, 0.004)])
TRUNK_Z = np.array([0.91, 1.01, 1.13, 1.28, 1.39, 1.48, 1.535, 1.565, 1.66])


def trunk(u, v, fine):
    z = 0.91 + v * 0.75
    t = turn(u)
    rx, ry, y0 = TRUNK(z)
    P = ring(t, rx, ry, y0, z + 0.04 * sm(1.02, 0.91, z) * np.sin(t) ** 2)
    P[..., 1] -= 0.028 * gauss(np.abs(P[..., 0]) - 0.060, 0.050) * gauss(z - 1.385, 0.060) * (np.cos(t) > 0)
    return P


def paint_trunk(u, v, P, N):
    z, x = P[..., 2], np.abs(P[..., 0])
    return Paint(u.shape, BLACK).put((z > 1.55) | ((P[..., 1] < 0) & (x < (z - 1.415) * 0.95)), SKIN)


M.add('trunk', trunk, 10, (TRUNK_Z - 0.91) / 0.75, (84, 80), paint_trunk, robe_weights)

# ---- the broad cream collar, lying over the shoulders and open in front
COLLAR_IN = np.array([(0.016, -0.066, 1.515), (0.050, -0.052, 1.580), (0.066, 0.008, 1.612), (0.045, 0.062, 1.612), (0.0, 0.072, 1.612)])
COLLAR_OUT = np.array([(0.080, -0.160, 1.400), (0.150, -0.104, 1.505), (0.172, 0.008, 1.598), (0.140, 0.110, 1.520), (0.0, 0.136, 1.480)])


def sheet(A, B, bulge=0.0):
    """The half sheet between two edges, `bulge` lifting its middle."""
    def fn(u, v, fine):
        k = np.linspace(0, 1, len(A))
        lerp = lambda E: np.stack([np.interp(u, k, E[:, i]) for i in range(3)], -1)
        P = lerp(A) * (1 - v)[..., None] + lerp(B) * v[..., None]
        P[..., 2] += bulge * np.sin(PI * v)
        return P
    return fn



def collar_weights(p):
    arm = bc.smooth(0.12, 0.24, abs(p.x)) * 0.92
    return bc.blend(bc.trunk_weights(p, neck=(1.585, 1.68)), {f"upperArm_{'L' if p.x > 0 else 'R'}": 1}, arm)


M.add('collar', sheet(COLLAR_IN, COLLAR_OUT, 0.010), 4, 2, (40, 24), flat(CREAM), collar_weights, closed=False, mirror=True, axis=lambda P: np.array([0, 0, 1.40]))

# ---- the half cape (Team colour): a drape over her left shoulder, and the long fall behind it


def paint_cape(u, v, P, N):
    return Paint(u.shape, TEAM).mul(0.95 + 0.09 * np.cos(3 * 2 * PI * u)).mul(1 - 0.25 * sm(0.5, 1.0, v))


CAPE = patch([
    [(0.215, 0.050, 1.530), (0.150, 0.108, 1.530), (0.030, 0.128, 1.520), (-0.130, 0.112, 1.490)],
    [(0.275, 0.120, 1.330), (0.160, 0.150, 1.330), (0.020, 0.140, 1.330), (-0.140, 0.135, 1.340)],
    [(0.300, 0.150, 1.050), (0.170, 0.205, 1.050), (0.010, 0.185, 1.050), (-0.135, 0.180, 1.090)],
    [(0.330, 0.170, 0.780), (0.190, 0.255, 0.780), (0.010, 0.235, 0.780), (-0.120, 0.230, 0.840)],
    [(0.350, 0.180, 0.500), (0.205, 0.300, 0.440), (0.020, 0.280, 0.500), (-0.090, 0.270, 0.640)]])
M.add('cape', CAPE, 5, 5, (76, 84), paint_cape, robe_weights, closed=False, team=True, axis=lambda P: np.array([0.08, -0.3, 1.0]))



def drape(u, v, fine):
    """A flaring cap round the upper arm, from under the collar halfway to the elbow, open below."""
    a = (u - 0.5) * 2 * 2.15
    r = 0.056 + 0.056 * v ** 1.6
    return xyz(0.105 + (0.280 - 0.035 * np.abs(u - 0.5)) * v, r * np.sin(a) * 1.05, 1.520 + r * np.cos(a))


M.add('drape', drape, 6, 3, (56, 40), lambda u, v, P, N: Paint(u.shape, TEAM).mul(1.04 - 0.16 * v), mantle_weights, closed=False, team=True, axis=lambda P: np.array([0.24, 0.0, 1.51]))

# ---- legs: slim Team breeches, then boots with huge bucket tops
M.add('thigh', tube([(0.070, 0.004, 1.00), (0.096, 0, 0.86), (0.100, -0.004, 0.70), (0.1, 0, 0.55)],
                    [(0.060, 0.074), (0.070, 0.080), (0.062, 0.068), (0.050, 0.052)], (0, 1, 0)), 6, 3, (36, 44),
      lambda u, v, P, N: Paint(u.shape, TEAM).mul(1.0 - 0.15 * v), bc.leg_weights, mirror=True, team=True)

BUCKET = [(0.44, 0.058, 0.066, 0), (0.53, 0.062, 0.066, 0), (0.665, 0.126, 0.138, 0.028), (0.590, 0.060, 0.064, 0)]  # z, half width, half depth, outward


def bucket(u, v, fine):
    k = np.array(BUCKET)
    z, rx, ry, dx = (np.interp(v * 3, np.arange(4), k[:, i]) for i in range(4))
    P = ring(turn(u), rx, ry, 0.0, z)
    P[..., 0] += 0.1 + dx
    return P


M.add('bucket', bucket, 8, 3, (56, 36), lambda u, v, P, N: Paint(u.shape, BOOT).mul(0.92 + 0.22 * sm(0.3, 0.6, v)).put(v > 0.67, LINING),
      lambda p: bc.blend({'thigh_L': 1}, {'shin_L': 1}, bc.smooth(0.55, 0.45, p.z)), mirror=True)
M.add('shaft', tube([(0.1, 0.004, 0.49), (0.1, 0.014, 0.34), (0.1, 0.004, 0.08)], [(0.042, 0.046), (0.052, 0.059), (0.034, 0.038)], (0, 1, 0)), 6, 3, (26, 40), flat(BOOT), bc.leg_weights, mirror=True)
M.add('boot', tube([(0.1, 0.062, 0.050), (0.1, 0.030, 0.052), (0.1, -0.050, 0.044), (0.1, -0.120, 0.022), (0.1, -0.180, 0.014)],
                   [(0.022, 0.044), (0.036, 0.054), (0.042, 0.043), (0.040, 0.022), (0.010, 0.010)], (0, 0, 1), sup=3), 6, 4, (24, 24), flat(BOOT), bc.foot_weights, mirror=True)

# ---- arms: black sleeves, wide cream cuffs, boot-coloured gloves
M.add('arm', tube([(0.10, 0.004, 1.500), (0.18, 0, 1.512), (0.30, 0, 1.52), (0.50, 0, 1.52), (0.70, 0, 1.52)],
                  [(0.040, 0.044), (0.054, 0.052), (0.050, 0.048), (0.036, 0.036), (0.032, 0.030)], (0, 0, 1)), 6, [0, 0.14, 0.38, 0.68, 1.0],
      (30, 48), flat(BLACK), arm_weights, mirror=True)
M.add('cuff', tube([(0.605, 0, 1.52), (0.600, 0, 1.52), (0.770, 0, 1.522)], [(0.030, 0.030), (0.070, 0.066), (0.027, 0.025)], (0, 0, 1)), 6, [0, 0.5, 1.0], (28, 20), flat(CREAM), wrist_weights, mirror=True)
M.mitts(flat(BOOT))

# ---- head
HEAD = [  # z: half width, front, back
    (1.600, 0.020, 0.078, 0.030), (1.625, 0.042, 0.084, 0.050), (1.655, 0.058, 0.083, 0.070), (1.695, 0.068, 0.084, 0.088), (1.735, 0.070, 0.086, 0.094),
    (1.775, 0.063, 0.074, 0.084), (1.800, 0.030, 0.035, 0.040)]
HEAD_Z = np.array([1.600, 1.622, 1.648, 1.668, 1.685, 1.712, 1.735, 1.800])


def relief(ax, z, front, fine):
    return (0.015 * gauss(ax, 0.013) * sm(1.735, 1.685, z) * sm(1.660, 1.680, z) - 0.005 * gauss(ax - 0.030, 0.016) * gauss(z - 1.712, 0.014)
            + 0.005 * gauss(ax, 0.018) * gauss(z - 1.650, 0.010))


def paint_head(u, v, P, N):
    """A plain face, a black domino across it with a pale glint for each eye, and a small muted mouth."""
    x, z = np.abs(P[..., 0]), P[..., 2]
    front = P[..., 1] < 0.01
    p = Paint(u.shape, SKIN)
    p.put(front * sm(0.0275, 0.0245, np.abs(z - 1.7120 - 0.10 * (x - 0.03)) + 0.010 * gauss(x, 0.012)), 0x25222b)
    p.put(front * gauss(x - 0.031, 0.0125) * gauss(z - 1.7090 - 0.16 * (x - 0.031), 0.0050), 0xd8d2c0, 0.85)
    return p.put(front * gauss(x, 0.014) * gauss(z - 1.6485, 0.0048), 0x8a4038, 0.8)


M.add('head', skull(HEAD, relief, 1.600, 1.800), 12, (HEAD_Z - 1.600) / 0.200, (84, 66), paint_head, bc.rigid('head'), ao=0.08)

# ---- dark hair, drawn back under the hat and tied low
HAIR_RINGS = profile([(1.600, 0.050, 0.050, 0.055), (1.660, 0.076, 0.084, 0.024), (1.720, 0.080, 0.096, 0.014), (1.790, 0.076, 0.090, 0.010)])


def hair_shell(u, v, fine):
    t = u * 2 * PI
    a = np.abs(t - PI)  # from the middle of the back
    low = 1.600 + 0.155 * sm(1.0, 1.95, a)
    z = 1.790 + v * (low - 1.790)
    rx, ry, y0 = HAIR_RINGS(z)
    return ring(t, rx, ry, y0, z)


M.add('hair', hair_shell, [0.14, 0.22, 0.28, 0.38, 0.5, 0.62, 0.72, 0.78, 0.86], [0, 0.5, 1.0], (44, 26), flat(HAIR), bc.rigid('head'), closed=False, axis=lambda P: np.array([0, 0.02, 1.70]))
M.add('tail', tube([(0, 0.075, 1.625), (0.0, 0.125, 1.600), (-0.01, 0.165, 1.510), (-0.02, 0.165, 1.360)], [(0.022, 0.022), (0.024, 0.022), (0.044, 0.032), (0.001, 0.001)], (0, 1, 0)), 5, 3, (20, 24), flat(HAIR), falling(1.44, 1.62))

# ---- the cavalier hat: tilted down to her left, the brim turned up on her right
TILT = -0.15


def hat(u, v, fine):
    t = turn(u)
    up = gauss(t + 1.35, 0.85) + gauss(t + 1.35 - 2 * PI, 0.85)  # where the brim is turned up
    left = 0.5 + 0.5 * np.sin(t)
    reach = 0.145 + 0.050 * left + 0.020 * np.cos(t) ** 2 - 0.050 * up
    k = np.clip(1 - v / 0.45, 0, 1)  # 1 at the rim, 0 at the crown
    c = np.clip((v - 0.45) / 0.35, 0, 1)  # up the crown
    top = np.clip((v - 0.80) / 0.20, 0, 1)
    r = (1 - 0.14 * c) * (1 - top)
    z = 1.759 + 0.058 * c + 0.004 * top + k * (0.052 * up + 0.050 * gauss(t - 0.65, 1.0))
    P = ring(t, 0.092 * r + k * reach, 0.110 * r + k * reach, 0.004, z)
    x, h = P[..., 0].copy(), P[..., 2] - 1.77
    P[..., 0] = x * np.cos(TILT) - h * np.sin(TILT)
    P[..., 2] = 1.770 + x * np.sin(TILT) + h * np.cos(TILT)
    return P


M.add('hat', hat, 14, [0, 0.45, 0.80, 1.0], (92, 44), flat(BLACK), bc.rigid('head'), axis=lambda P: np.array([0, 0, 1.60]), ao=0.5)

# ---- one giant plume, sweeping back and down behind her right shoulder: a sheet folded in a shallow V along its rib, its outer edge notched
RIB = CubicSpline(np.linspace(0, 1, 8), np.array([(-0.080, -0.085, 1.752), (-0.200, 0.010, 1.766), (-0.310, 0.130, 1.742), (-0.390, 0.240, 1.660), (-0.425, 0.320, 1.530),
                                                  (-0.410, 0.340, 1.380), (-0.355, 0.310, 1.260), (-0.275, 0.260, 1.245)]))
BARBS = np.array([(0, 0.004, 0.004), (0.14, 0.030, 0.030), (0.30, 0.080, 0.055), (0.34, 0.045, 0.060), (0.46, 0.125, 0.072), (0.50, 0.066, 0.075), (0.62, 0.165, 0.082),
                  (0.66, 0.080, 0.082), (0.77, 0.165, 0.074), (0.81, 0.070, 0.066), (0.90, 0.110, 0.044), (1.0, 0.001, 0.001)])  # v: width outside the rib, inside it


def plume(u, v, fine):
    a = RIB(v, 1)
    a = a / np.linalg.norm(a, axis=-1, keepdims=True)
    b = np.array([0.55, 0.835, 0.0])  # across the plume's own plane, toward her back
    n = np.cross(b, a)
    n = n / np.linalg.norm(n, axis=-1, keepdims=True)
    out, inn = np.interp(v, BARBS[:, 0], BARBS[:, 1]), np.interp(v, BARBS[:, 0], BARBS[:, 2])
    s = (u - 0.5) * 2
    w = np.where(s > 0, s * out, s * inn)
    return RIB(v) + n * (0.86 * w)[..., None] + b * (0.65 * np.abs(w))[..., None]


M.add('plume', plume, 2, BARBS[:, 0], (48, 76), lambda u, v, P, N: Paint(u.shape, CREAM).mul(1.04 - 0.12 * v), bc.rigid('head'), closed=False, ao=0.4, axis=lambda P: np.array([0, 0.30, 1.50]))

result = M.finish()
