"""
Generates the Croc Body, made as a PlayStation character (Metal Gear Solid's level of detail): a crocodile river priest of ancient
Egypt who judges the dead. A long heavy snout, a wide striped head cloth, a flat gold collar, a pleated Team-coloured kilt and cape,
and a thick tail curving down to his left.

    python art/build_croc_psx.py [--save] [--no-ao]

How it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('croc_psx', ps1=True)

GREEN, PALE, DEEP = 0x64834a, 0xc6c08e, 0x3f5636
GOLD, TURQUOISE, TOOTH = 0xcc9d3c, 0x2c8f8c, 0xeae0bd


def flat(colour):
    return lambda u, v, P, N: Paint(u.shape, colour)


def loft(rows, ts=None):
    """Flat planes between rows of points: `rows[i][j]` at v = ts[i] and u = j / (m - 1). Its corners fall on the mesh's."""
    G = np.array(rows, float)
    n, m = G.shape[:2]
    tv = np.linspace(0, 1, n) if ts is None else np.array(ts, float)

    def fn(u, v, fine):
        a = np.clip(u, 0, 1) * (m - 1)
        j = np.minimum(a.astype(int), m - 2)
        i = np.clip(np.searchsorted(tv, v, side='right') - 1, 0, n - 2)
        s, t = (a - j)[..., None], ((v - tv[i]) / (tv[i + 1] - tv[i]))[..., None]
        return (G[i, j] * (1 - s) + G[i, j + 1] * s) * (1 - t) + (G[i + 1, j] * (1 - s) + G[i + 1, j + 1] * s) * t

    return fn


def both(half):
    """A row of points from the middle round his left side to the middle again, carried on round his right side."""
    return list(half) + [(-x, y, z) for x, y, z in half[-2::-1]]


# ---- trunk: a massive bare chest with a pale belly, and a thick neck
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.96, 0.150, 0.115, 0.0), (1.10, 0.150, 0.118, -0.004), (1.22, 0.162, 0.118, -0.002), (1.36, 0.214, 0.138, 0.0),
    (1.46, 0.222, 0.134, 0.006), (1.55, 0.170, 0.100, 0.014), (1.60, 0.095, 0.082, 0.012), (1.67, 0.078, 0.078, 0.004)])
TRUNK_Z = np.array([0.98, 1.10, 1.22, 1.33, 1.40, 1.50, 1.60, 1.67])


def trunk(u, v, fine):
    z = 0.98 + v * 0.69
    t = turn(u)
    rx, ry, y0 = TRUNK(z)
    P = ring(t, rx, ry, y0, z)
    P[..., 1] -= 0.026 * gauss(np.abs(P[..., 0]) - 0.085, 0.070) * gauss(z - 1.405, 0.050) * (np.cos(t) > 0)
    return P


def paint_trunk(u, v, P, N):
    x, z = np.abs(P[..., 0]), P[..., 2]
    return Paint(u.shape, GREEN).put((P[..., 1] < 0) * sm(0.008, -0.008, x - 0.075 - 0.10 * sm(1.10, 1.40, z)), PALE)


M.add('trunk', trunk, 10, (TRUNK_Z - 0.98) / 0.69, (76, 56), paint_trunk, bc.trunk_weights)

# ---- the kilt (Team colour): to the shins, wide, in broad pleats, standing out in front
KILT = profile([(0.26, 0.262, 0.244, 0.018), (0.60, 0.232, 0.202, 0.008), (0.88, 0.200, 0.158, 0.0), (1.03, 0.178, 0.142, 0.0), (1.09, 0.166, 0.134, 0.0)])
PLEATS = 7


def kilt(u, v, fine):
    z = 1.09 - v * 0.83
    t = turn(u)
    rx, ry, y0 = KILT(z)
    fold = 0.016 * sm(1.0, 0.4, z) * np.cos(PLEATS * 2 * PI * u)
    P = ring(t, rx + fold, ry + fold, y0, z)
    P[..., 1] -= 0.05 * sm(1.0, 0.26, z) * gauss(t, 0.45)
    return P


def paint_kilt(u, v, P, N):
    p = Paint(u.shape, TEAM_LIGHT).mul(np.full(u.shape, 0.80))
    return p.mul(0.93 - 0.13 * np.cos(PLEATS * 2 * PI * u)).mul(1 - 0.25 * sm(0.5, 1.0, v))


M.add('kilt', kilt, 14, [0, 0.11, 0.38, 0.70, 1.0], (104, 72), paint_kilt, bc.drape_weights, team=True)


def belt(u, v, fine):
    z = 1.130 - v * 0.085
    rx, ry, y0 = KILT(np.minimum(z, 1.09))
    return ring(turn(u), rx + 0.022, ry + 0.022, y0, z)


M.add('belt', belt, 10, 1, (60, 8), flat(GOLD), bc.drape_weights)

# ---- shins and clawed feet
M.add('leg', tube([(0.1, 0.016, 0.335), (0.1, 0.016, 0.25), (0.1, 0.010, 0.07)], [(0.058, 0.062), (0.064, 0.070), (0.044, 0.050)], (0, 1, 0)),
      6, 2, (24, 24), flat(GREEN), bc.leg_weights, mirror=True)


def foot_row(y, w, top):
    return [(0.105, y, top), (0.105 - w * 0.75, y, top * 0.75), (0.105 - w, y, 0.004), (0.105 + w, y, 0.004), (0.105 + w * 0.75, y, top * 0.75), (0.105, y, top)]


M.add('foot', loft([foot_row(0.085, 0.030, 0.07), foot_row(0.02, 0.048, 0.125), foot_row(-0.08, 0.062, 0.080), foot_row(-0.165, 0.076, 0.040), foot_row(-0.166, 0.004, 0.012)]),
      5, 4, (28, 24), flat(GREEN), bc.foot_weights, mirror=True)
for i, (x, y) in enumerate([(-0.050, -0.215), (0.0, -0.235), (0.052, -0.215)]):
    M.add(f'claw{i}', tube([(0.105 + x * 0.9, -0.145, 0.024), (0.105 + x * 1.15, y, 0.004)], [(0.022, 0.022), (0.001, 0.001)], (0, 0, 1)), 3, 1, (6, 6), flat(TOOTH), bc.foot_weights, mirror=True)

# ---- arms: bare and heavy, with gold bracers


def shoulder_weights(p):
    return bc.blend(arm_weights(p) if p.x > 0.21 else {'upperArm_L': 1}, {'spine': 1}, bc.smooth(0.20, 0.11, p.x) * 0.95)


def paint_arm(u, v, P, N):
    return Paint(u.shape, GREEN).put(P[..., 0] > 0.600, GOLD)


M.add('arm', tube([(0.10, 0.006, 1.490), (0.19, 0, 1.512), (0.32, 0, 1.52), (0.50, 0, 1.52), (0.60, 0, 1.52), (0.775, 0, 1.522)],
                  [(0.065, 0.070), (0.080, 0.080), (0.075, 0.075), (0.056, 0.054), (0.070, 0.068), (0.043, 0.039)], (0, 0, 1)), 6, [0, 0.13, 0.36, 0.60, 0.735, 0.76, 1.0],
      (30, 52), paint_arm, shoulder_weights, mirror=True)
M.mitts(flat(GREEN))

# ---- the head: a crocodile's, brow ridges over the eyes and a long snout (rows from the back of the skull to its tip)


def head_row(y, top, brow, eye, lip, under):
    return both([(0, y, top), (brow[0], y, brow[1]), (eye[0], y, eye[1]), (lip[0], y, lip[1]), (0, y, under)])


HEAD = [
    head_row(0.080, 1.790, (0.055, 1.785), (0.085, 1.735), (0.085, 1.645), 1.640),
    head_row(-0.045, 1.780, (0.066, 1.782), (0.088, 1.752), (0.112, 1.660), 1.655),
    head_row(-0.095, 1.778, (0.076, 1.798), (0.084, 1.765), (0.110, 1.672), 1.668),
    head_row(-0.140, 1.748, (0.046, 1.752), (0.072, 1.732), (0.100, 1.680), 1.675),
    head_row(-0.265, 1.730, (0.036, 1.726), (0.054, 1.708), (0.076, 1.680), 1.676),
    head_row(-0.390, 1.746, (0.046, 1.756), (0.070, 1.716), (0.081, 1.676), 1.674),
    head_row(-0.440, 1.714, (0.034, 1.718), (0.052, 1.698), (0.056, 1.676), 1.674),
    head_row(-0.441, 1.690, (0.002, 1.690), (0.002, 1.690), (0.002, 1.690), 1.690)]


def paint_head(u, v, P, N):
    """Two yellow smudges under the brows; the roof of the mouth dark."""
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    p = Paint(u.shape, GREEN)
    d = np.sqrt(((x - 0.072) / 1.0) ** 2 + ((y + 0.112) / 1.1) ** 2 + ((z - 1.762) / 0.75) ** 2)
    p.put(gauss(d, 0.026), 0x27331f, 0.9).put(gauss(d, 0.013), 0xe8c23a)
    return p.put(np.abs(u - 0.5) < 0.12, 0x5a2a2a)


M.add('head', loft(HEAD, [0, 0.16, 0.28, 0.40, 0.62, 0.86, 0.98, 1.0]), 8, [0, 0.16, 0.28, 0.40, 0.62, 0.86, 0.98, 1.0], (72, 78), paint_head, bc.rigid('head'), ao=0.3, bump=0)


def jaw_row(y, w, top, low):
    return both([(0, y, top), (w, y, top), (w * 0.66, y, low), (0, y, low)])


M.add('jaw', loft([jaw_row(0.02, 0.098, 1.665, 1.585), jaw_row(-0.12, 0.088, 1.655, 1.596), jaw_row(-0.27, 0.058, 1.630, 1.590), jaw_row(-0.385, 0.054, 1.612, 1.582), jaw_row(-0.415, 0.030, 1.612, 1.595)]),
      6, 4, (40, 36), lambda u, v, P, N: Paint(u.shape, PALE).put((u < 0.16) | (u > 0.84), 0x5a2a2a), bc.rigid('head'), ao=0.4)

LIP = np.array([(0.106, -0.125, 1.682), (0.076, -0.265, 1.682), (0.081, -0.390, 1.678), (0.056, -0.438, 1.678), (0.0, -0.440, 1.678)])
LIP_AT = np.array([0, 0.30, 0.66, 0.84, 1.0])


def teeth(u, v, fine):
    """One zigzag round the edge of the upper jaw."""
    q = np.stack([np.interp(u, LIP_AT, LIP[:, i]) for i in range(3)], -1) * np.array([0.97, 0.995, 1])
    q[..., 2] -= v * 0.052 * (1 - np.abs((u * 4) % 1 - 0.5) * 2) * (0.8 + 0.4 * u)
    return q


M.add('teeth', teeth, 8, 1, (30, 6), flat(TOOTH), bc.rigid('head'), closed=False, mirror=True, axis=lambda P: np.array([0, -0.2, 1.67]), ao=0.0)

# ---- the head cloth: from the brow down and wide behind the jaw, its fronts lying on the collar (three broad bands)


def cloth_row(edge, lappet, side, back, mid, notch=None):
    """`notch`: where the lappet leaves the rest of the hem, on the last row."""
    half = [edge, lappet, notch or lappet, side, back]
    return half + [mid] + [(-x, y, z) for x, y, z in half[::-1]]


NEMES = [
    cloth_row((0, 0.0, 1.834), (0, 0.01, 1.834), (0, 0.02, 1.834), (0, 0.04, 1.834), (0, 0.04, 1.834)),
    cloth_row((0.0, -0.092, 1.800), (0.050, -0.075, 1.808), (0.092, 0.010, 1.808), (0.062, 0.098, 1.805), (0, 0.120, 1.805)),
    cloth_row((0.092, -0.078, 1.799), (0.118, -0.045, 1.782), (0.142, 0.025, 1.765), (0.090, 0.128, 1.755), (0, 0.150, 1.755)),
    cloth_row((0.128, -0.085, 1.690), (0.175, -0.050, 1.688), (0.220, 0.035, 1.690), (0.130, 0.155, 1.670), (0, 0.175, 1.670)),
    cloth_row((0.118, -0.172, 1.596), (0.190, -0.150, 1.622), (0.285, 0.040, 1.658), (0.155, 0.180, 1.570), (0, 0.200, 1.560)),
    cloth_row((0.078, -0.258, 1.410), (0.155, -0.252, 1.425), (0.268, 0.045, 1.646), (0.150, 0.186, 1.530), (0, 0.208, 1.500), notch=(0.190, -0.150, 1.622))]


def paint_nemes(u, v, P, N):
    return Paint(u.shape, TURQUOISE).put((v > 0.40) & (v < 0.72), GOLD)


M.add('nemes', loft(NEMES), 10, 5, (72, 54), paint_nemes, falling(1.52, 1.66), closed=False, axis=lambda P: np.array([0, 0.0, 1.62]), ao=0.7, bump=0)

# ---- the wide flat gold collar


def collar(u, v, fine):
    t = turn(u)
    side = np.abs(np.sin(t))
    rx, ry = 0.095 + v * 0.235, 0.085 + v * 0.140
    return ring(t, rx, ry, 0.010, 1.632 - v * 0.165 * (1 - side ** 1.3) - 0.030 * side * v ** 3)


def collar_weights(p):
    return bc.blend({'spine': 1}, {'upperArm_L' if p.x > 0 else 'upperArm_R': 1}, bc.smooth(0.16, 0.33, abs(p.x)) * 0.30)


M.add('collar', collar, 12, 2, (80, 26), lambda u, v, P, N: Paint(u.shape, GOLD).mul(0.80 + 0.25 * v), collar_weights, axis=lambda P: np.array([0, 0, 1.2]))

# ---- a half cape down the back (Team colour), its hem cut on the slant to his right
CAPE = [[(k * w, y - 0.035 * k * k, z0 + k * slant) for k in (1, 0.4, -0.4, -1)] for w, y, z0, slant in [(0.175, 0.150, 1.520, 0), (0.170, 0.156, 1.28, 0.0), (0.215, 0.205, 0.97, 0.10)]]


def paint_cape(u, v, P, N):
    return Paint(u.shape, TEAM_LIGHT).mul(0.86 - 0.14 * v + 0.05 * np.cos(3 * 2 * PI * u))


M.add('cape', loft(CAPE), 3, 2, (56, 44), paint_cape, bc.trunk_weights, closed=False, team=True, axis=lambda P: np.array([0, 0, 1.3]))

# ---- the tail: out from under the cape, down and round to his left
TAIL = [(0, 0.06, 1.00), (0.01, 0.24, 0.86), (0.05, 0.42, 0.62), (0.18, 0.55, 0.42), (0.39, 0.56, 0.35), (0.60, 0.46, 0.42)]


def paint_tail(u, v, P, N):
    return Paint(u.shape, GREEN).put(np.abs(u - 0.25) < 0.10, DEEP)


M.add('tail', tube(TAIL, [(0.125, 0.10), (0.120, 0.105), (0.098, 0.098), (0.072, 0.078), (0.044, 0.050), (0.001, 0.001)], (0, 1, 1)), 6, 6, (40, 60), paint_tail, bc.rigid('hips'))

result = M.finish()
