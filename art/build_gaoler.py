"""
Generates the Gaoler Body: the head of the frozen keep's wardens. He carries on his back the great silver seal that broke, a wheel as wide as his shoulders,
and wears the keep itself: leaning slabs of black iron inlaid with silver, a lintel for a brow, and under it a blank silver plate for a face.

    python art/build_gaoler.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('gaoler')  # nothing may rise above z 1.84
add = M.add

# ---- colours (sRGB)
BLACK = 0x3b414c
BLACK_DARK = 0x2b2f38
SILVER = 0xc3cad0
SILVER_DARK = 0x737c86
IRON = 0x868b91
BRASS = 0xa8854a
BRASS_LIGHT = 0xdcbc76
CLOTH = 0x3b4049
GLOW = 0x9fe4ff
SOOT = 0x101218

head_w = bc.rigid('head')
spine_w = bc.rigid('spine')


def squared(ang, n):
    """How far a rounded square's edge is at `ang`, against a circle's: 1 at its sides, more at its corners."""
    return (np.abs(np.cos(ang)) ** n + np.abs(np.sin(ang)) ** n) ** (-1 / n)


def slabs(p, P, N, frost=0.0, wear=1.0):
    """The keep's black slab as armour: dark, chipped, pale at its worn places."""
    p = metal(p, P, N, 0.85, 0.0)
    p.put(sm(0.55, 1.1, noise(P, 18) + 0.5 * noise(P, 75)), 0x6d7683, 0.35 * wear)
    p.put(noise(P * np.array([1, 1, 0.35]), 120) > 1.0, 0xa7b0ba, 0.35 * wear)
    return rime(p, P, np.asarray(frost, float) + 0 * P[..., 0])


# ================================================================ the trunk every layer lies on
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.22, 0.350, 0.312, 0.014), (0.45, 0.322, 0.284, 0.011), (0.75, 0.282, 0.242, 0.006), (0.98, 0.240, 0.200, 0.004), (1.10, 0.226, 0.182, 0.002),
    (1.22, 0.236, 0.186, 0.002), (1.36, 0.250, 0.190, 0.004), (1.45, 0.232, 0.168, 0.008), (1.53, 0.160, 0.124, 0.008), (1.58, 0.100, 0.095, 0.008)])


def trunk(t, z, off=0.0):
    rx, ry, y0 = TRUNK(z)
    return ring(t, rx + off, ry + off, y0, z)


def paint_scales(u, v, P, N):
    """Small iron plates laced over one another, down to the hem."""
    z = P[..., 2]
    e, c, i = scales(u * 54, z / 0.040)
    p = metal(Paint(u.shape, 0x3d434d), P, N, 0.8, 0.05)
    p.mul(0.78 + 0.35 * i).put(e, SOOT, 0.85).put(sm(0.3, 0.9, c) * 0.5, 0x7a8490, 0.4)
    return rime(p, P, 0.72 * sm(0.42, 0.22, z)).c


def skirt(u, v, fine):
    z, t = 0.235 + v * 0.93, turn(u)
    return trunk(t, z, 0.006 * sm(1.0, 0.4, z) * np.cos(8 * t) - 0.004)


add('skirt', skirt, 20, 5, (400, 200), paint_scales, robe_weights)

# ================================================================ the cuirass: three leaning slabs, each standing on the one below
CUIRASS = profile([  # v: z, how far off the trunk
    (0, 1.085, 0.004), (0.04, 1.085, 0.026), (0.30, 1.200, 0.012), (0.34, 1.200, 0.030), (0.62, 1.335, 0.012), (0.66, 1.335, 0.028), (0.88, 1.465, 0.012), (1.0, 1.560, 0.004)])
CUIRASS_V = [0, 0.055, 0.285, 0.355, 0.605, 0.675, 0.86, 1.0]  # just inside each slab: on a ledge, a normal would face the ground


def cuirass(u, v, fine):
    t = turn(u)
    z, off = CUIRASS(v)
    k = 1 + 0.55 * (squared(t, 4) - 1) * sm(1.52, 1.40, z)
    P = trunk(t, z, off + (0.003 * noise2(t * 5, z * 14, 3) if fine else 0))
    return P * np.stack([k, k, 1 + 0 * k], -1)


def paint_cuirass(u, v, P, N):
    t = turn(u)
    p = Paint(u.shape, 0x4b525e)
    up = np.minimum(np.minimum(np.abs(v - 0.30), np.abs(v - 0.62)), np.abs(v - 0.99))
    p = slabs(p, P, N, 0.32 * sm(1.40, 1.50, P[..., 2]))
    for a, b in ((0.04, 0.30), (0.34, 0.62), (0.66, 0.92)):
        p.put(np.abs(v - (a + 0.045)) < 0.016, SILVER, 0.9).put(np.abs(v - (a + 0.075)) < 0.007, SOOT, 0.7)
    p.put(sm(0.030, 0.0, up), SOOT, 0.75)
    # Upright joints, not one over another.
    row = np.where(v < 0.32, 0.0, np.where(v < 0.64, 0.35, 0.1))
    x = (t * 7 / (2 * PI) + row) % 1.0
    return p.put(np.abs(x - 0.5) < 0.020, SOOT, 0.75).c


add('cuirass', cuirass, 24, CUIRASS_V, (420, 190), paint_cuirass, bc.trunk_weights)

# ================================================================ the tabard (Team colour): a wide sheet before and one behind
Z0, Z1 = 0.300, 1.500
TAB_Z = np.array([Z0, 0.44, 0.60, 0.78, 0.94, 1.06, 1.13, 1.22, 1.34, 1.43, 1.50])
FRONT = profile([(0.30, 0.74), (0.80, 0.70), (1.06, 0.62), (1.13, 0.60), (1.40, 0.58), (1.50, 0.66)])
BACK = profile([(0.30, 1.16), (0.80, 1.14), (1.06, 1.05), (1.13, 1.02), (1.40, 0.90), (1.50, 0.9)])
OVER = profile([(0.30, 0.020), (1.03, 0.022), (1.10, 0.036), (1.20, 0.048), (1.34, 0.048), (1.45, 0.034), (1.50, 0.022)])


def tabard(side):
    half = BACK if side else FRONT

    def fn(u, v, fine):
        a, z = u * 2 - 1, Z0 + v * (Z1 - Z0)
        t = a * half(z)[0]
        low = sm(1.04, 0.45, z)
        d = OVER(z)[0] + low * (0.010 + 0.026 * (0.5 + 0.5 * np.cos((5 if side else 4) * PI * a + 0.5)))
        d = d + 0.05 * (squared(t, 4) - 1) * sm(1.05, 1.15, z) * 1.4
        if fine:
            d = d + 0.004 * gauss(z - 1.03, 0.09) * np.cos(34 * t + 3 * np.sin(5 * t)) + 0.008 * low * noise2(a * 6, z * 2.4, 5 + side * 9) + 0.004 * noise2(a * 18 + z * 5, z * 6, 7)
        return trunk(t + (PI if side else 0.0), z, d)
    return fn


def seal_mask(x, z, R):
    """The order's great seal, radius `R`, as on the keep's doors: a ring in a ring, barred across; cracked."""
    r = np.hypot(x, z) / R
    line = (np.abs(r - 0.90) < 0.085) | (np.abs(r - 0.36) < 0.080) | ((r > 0.36) & (r < 1.28) & (np.abs(z) < 0.075 * R))
    crack = np.abs(x * 0.8 - z * 0.6 - 0.10 * R + 0.10 * R * np.sin(z / R * 9)) < 0.045 * R
    return line & ~crack


def paint_tabard(side):
    half = BACK if side else FRONT

    def paint(u, v, P, N):
        a, z = u * 2 - 1, Z0 + v * (Z1 - Z0)
        rx, ry, _ = TRUNK(z)
        s = a * half(z)[0]
        x = (rx if not side else 0.92 * rx) * s
        edge = (half(z)[0] - np.abs(s)) * 0.5 * (rx + ry)
        p = Paint(u.shape, 0xd2d2d2)
        band = (edge > 0.006) & (edge < 0.040)
        hem = (z > 0.375) & (z < 0.455) & (edge > 0.006)
        p.put(band | hem, TEAM_DARK)
        p.put(band & ~hem & runes(z / 0.042, (edge - 0.006) / 0.034, 3), TEAM_LIGHT, 0.9)
        p.put(hem & seals(u * (13 if side else 8), (z - 0.375) / 0.08), TEAM_LIGHT, 0.95)
        p.put(seal_mask(x, z - 0.735, 0.135), 0x474747, 0.95)
        cloth(p, P, 0.07)
        p.mul(1 - 0.30 * sm(1.04, 0.5, z) * sm(0.55, 0.0, 0.5 + 0.5 * np.cos((5 if side else 4) * PI * a + 0.5)))
        p.put(sm(0.8, 1.3, noise(P, 12) + 0.5 * noise(P, 45)), 0x70747a, 0.35)
        return rime(p, P, 0.62 * sm(0.60, 0.30, z), 0xffffff, 0xe2e2e2, 0.8).c
    return paint


LONG = np.array([0.045, 0.080, 0.025, 0.100, 0.050, 0.030, 0.090, 0.060, 0.030, 0.075])
for i, nm in enumerate(('tabard_front', 'tabard_back')):
    n = (12, 16)[i]
    sheet = tabard(i)
    inside = lambda P: P * np.array([0, 0, 1])
    add(nm, sheet, n, (TAB_Z - Z0) / (Z1 - Z0), ((250, 420), (300, 420))[i], paint_tabard(i), robe_weights, closed=False, team=True, axis=inside)

    def hem(u, v, fine, sheet=sheet, n=n, i=i):
        tooth = np.interp(u * n, np.arange(n + 1), np.append(np.stack([np.full(n // 2, 0.004), np.roll(LONG, i * 3)[:n // 2]], -1).ravel(), 0.03))
        z = Z0 + 0.030 - v * (0.052 + tooth)
        P = sheet(u, np.clip((z - Z0) / (Z1 - Z0), 0, 1), False)
        k = P * np.array([1, 1, 0]) * (0.009 - 0.007 * v)[..., None] / 0.32
        P = P + k
        P[..., 2] = z
        return P

    add(nm + '_ice', hem, n, [0, 0.4, 1], ((200, 36), (270, 36))[i], lambda u, v, P, N: ice(Paint(u.shape, 0xffffff), P, N).put(sm(0.4, 0.0, v), 0xe4eef4, 0.8).c, robe_weights, closed=False, axis=inside, ao=0.3)

# ---- slabs over his hips
for i, (top, low, off) in enumerate([(0.93, 0.66, 0.020), (1.085, 0.84, 0.036)]):
    def tasset(u, v, fine, top=top, low=low, off=off):
        a, z = u * 2 - 1, low + v * (top - low)
        t = PI / 2 - 0.12 + a * (0.50 + 0.05 * (1 - v))
        edge = np.interp(np.minimum(np.minimum(u, 1 - u) * 8, v * 9), [0, 1], [0.0, 1.0])
        return trunk(t, z, off * (0.45 + 0.55 * edge) + 0.020 * (1 - v) + (0.002 * noise2(a * 5, z * 20, 4) if fine else 0))

    def paint_tasset(u, v, P, N, top=top, low=low):
        p = slabs(Paint(u.shape, BLACK), P, N, 0.62 * sm(0.22, 0.0, v))
        e = np.minimum(np.minimum(u, 1 - u) * 0.30, v * (top - low))
        p.put(np.abs(e - 0.026) < 0.0055, SILVER, 0.92).put(np.abs(e - 0.036) < 0.003, SOOT, 0.7)
        return p.put(v > 0.93, SOOT, 0.7).c

    add(f'tasset{i}', tasset, [0, 0.12, 0.5, 0.88, 1], [0, 0.12, 0.55, 1], (150, 130), paint_tasset, robe_weights, closed=False, mirror=True, axis=lambda P: P * np.array([0, 0, 1]))

# ================================================================ belt


def belt(u, v, fine):
    t = turn(u)
    d = 0.050 + 0.010 * np.sin(PI * v) + 0.030 * (squared(t, 4) - 1)
    return trunk(t, 1.098 + 0.066 * (v - 0.5), d)


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, 0x3a3230), P)
    x = (u * 30) % 1.0
    p.put(np.abs(x - 0.5) < 0.30, metal(Paint(u.shape, 0x666e79), P, N, 0.9, 0.05).c).put(np.abs(np.abs(x - 0.5) - 0.32) < 0.04, SOOT, 0.8)
    p.put(np.hypot((x - 0.5) * 0.9, v - 0.5) < 0.12, SOOT, 0.8)
    return p.put(np.abs(v - 0.5) > 0.44, SOOT, 0.7).c


add('belt', belt, 24, 2, (440, 34), paint_belt, bc.trunk_weights)

# ================================================================ the seal on his back: a broken silver wheel
HUB = np.array([0.0, 0.262, 1.383])
WHEEL_R, HUB_R = 0.428, 0.118
GAP = (math.radians(26), math.radians(54))  # what broke out of it, clockwise from the top as seen from in front of him... on his left


RING_W = 0.044  # half the width of its flat band


def outer(u, v, fine):
    lo, hi = GAP[1], GAP[0] + 2 * PI
    b = lo + u * (hi - lo)
    a = (v + 0.125) * 2 * PI
    q = squared(a, 12)
    jag = 0.10 * np.cos(a) * q * (sm(0.02, 0, u) - sm(0.98, 1, u))  # broken off aslant
    r = WHEEL_R - RING_W + 0.024 + (RING_W + 0.004 * np.cos(9 * b + 1)) * np.cos(a) * q
    # The ring has sprung: its loose end stands a little out.
    return xyz(HUB[0] + r * np.sin(b + jag), HUB[1] + 0.013 * np.sin(a) * q + 0.022 * sm(0.10, 0, u), HUB[2] + r * np.cos(b + jag))


def silver(u, P, N):
    p = metal(Paint(u.shape, SILVER), P, N, 0.55, 0.0, 1.4)
    return p.put(sm(0.4, 1.1, noise(P, 16) + 0.5 * noise(P, 70)), 0x5a646f, 0.6)


def paint_ring(u, v, P, N):
    """The broad faces of the band are cut with the order's seals between two lines, the inner one still lit."""
    p = silver(u, P, N)
    q = (v * 4) % 1.0  # across the side of the band this is on: 0 the outer side
    side = np.floor(v * 4).astype(int) % 4
    x = np.where(side == 2, 1 - q, q)
    face = (side == 0) | (side == 2)
    p.put(face & (x > 0.20) & (x < 0.72), 0x39424d, 0.85)
    p.put(face & (x > 0.20) & (x < 0.72) & seals(u * 26, (x - 0.20) / 0.52), 0xdfe6ea, 0.95)
    p.put(face & (np.abs(x - 0.84) < 0.055), 0x1d4863).put(face & (np.abs(x - 0.84) < 0.026), GLOW, 0.95)
    p.put(face & (np.abs(x - 0.10) < 0.02), SOOT, 0.7).put(~face, SILVER_DARK, 0.5)
    crack = np.abs(((u * 7 + 0.05 * np.sin(x * 9 + np.floor(u * 7) * 3)) % 1.0) - 0.5) < 0.008
    p.put(crack, SOOT, 0.9).put((u < 0.006) | (u > 0.994), 0x4f5863)
    return rime(p, P, 0.60 * sm(1.62, 1.82, P[..., 2]) + 0.35 * (side == 3) * sm(1.3, 1.5, P[..., 2])).c


add('wheel', outer, np.concatenate([[0], np.linspace(0.02, 0.98, 30), [1]]), 4, (640, 110), paint_ring, spine_w, closed=False, ao=0.35,
    axis=lambda P: HUB + (P - HUB) * np.array([1, 0, 1]) / np.maximum(np.linalg.norm((P - HUB) * np.array([1, 0, 1]), axis=-1, keepdims=True), 1e-9) * (WHEEL_R - 0.02))


def paint_spoke(u, v, P, N):
    p = silver(u, P, N)
    p.put(np.abs(np.abs(np.sin(u * 2 * PI)) - 1) < 0.012, 0x2c5d78, 0.9)
    return rime(p, P, 0.30 * sm(0.2, 0.8, N[..., 2])).c


# Three spokes hold the band; between them three spikes point at it, one snapped off short.
for i, (deg, end, wide) in enumerate([(-60, None, 0.024), (60, None, 0.024), (180, None, 0.024), (0, 0.330, 0.030), (120, 0.330, 0.030), (240, 0.235, 0.030)]):
    way = np.array([math.sin(math.radians(deg)), 0, math.cos(math.radians(deg))])
    tip = WHEEL_R - 0.05 if end is None else end
    add(f'spoke{i}', tube([HUB + way * k for k in (0.05, 0.12, 0.55 * tip + 0.05, tip)], [(0.030, 0.013), (wide, 0.013), (0.8 * wide, 0.012), (0.026, 0.012) if end is None else (0.001, 0.004)], (0, 1, 0)), 4, 3, (30, 90),
        paint_spoke, spine_w, ao=0.5)


def hub(u, v, fine):
    k, y = np.interp(v, [0, 0.2, 0.45, 0.6, 1.0], [0.60, 1, 1, 0.86, 0.001]), np.interp(v, [0, 0.2, 0.45, 0.6, 1.0], [-0.060, -0.020, 0.018, 0.026, 0.026])
    a = u * 2 * PI
    return xyz(HUB[0] + HUB_R * k * np.cos(a), HUB[1] + y, HUB[2] + HUB_R * k * np.sin(a))


def paint_hub(u, v, P, N):
    p = metal(Paint(u.shape, SILVER), P, N, 0.9, 0.0)
    x, z = P[..., 0], P[..., 2] - HUB[2]
    p.put((v > 0.5) & seal_mask(x, z, 0.098), SOOT, 0.9)
    return rime(p, P, 0.3 * sm(0.0, 0.12, z)).c


add('hub', hub, 12, [0, 0.2, 0.45, 0.6, 1.0], (130, 110), paint_hub, spine_w)

# ---- the chains he carries it by, over his shoulders to the belt


def chain_paint(n):
    """Links on a tube along v: flat ones and edge-on ones in turn. u goes round the tube."""
    def paint(u, v, P, N):
        s = v * n
        x = (s - np.floor(s)) * 2 - 1
        flat = np.floor(s).astype(int) % 2 == 0
        y = np.abs(((u + 0.25) * 2) % 1.0 - 0.5) * 2
        k = np.where(flat, np.maximum(gauss(np.hypot(x * 0.85, y * 1.15) - 0.72, 0.24), sm(0.45, 0.2, y) * sm(0.62, 0.8, np.abs(x))), sm(0.42, 0.16, y) * sm(1.15, 0.9, np.abs(x)))
        p = metal(Paint(u.shape, IRON), P, N, 0.8, 0.06)
        return p.put(1 - np.clip(k * 1.3, 0, 1), SOOT, 0.88).c
    return paint


add('chain', tube([(0.135, 0.120, 1.545), (0.138, 0.010, 1.585), (0.142, -0.115, 1.510), (0.148, -0.208, 1.400), (0.150, -0.232, 1.250), (0.148, -0.226, 1.115)],
                  [(0.021, 0.019)] * 6, (1, 0, 0)), 4, 9, (44, 330), chain_paint(15), bc.trunk_weights, mirror=True, ao=0.7)

# ================================================================ the shoulders: a stack of leaning slabs on each arm
# Along v: out of the crown, down over each lip (x along the arm, radius), and back up inside the mouth.
BIG = [(0.070, 0.001), (0.078, 0.120), (0.150, 0.162), (0.222, 0.186), (0.226, 0.160), (0.300, 0.188), (0.392, 0.218), (0.384, 0.192), (0.330, 0.120), (0.310, 0.001)]
SMALL = [(0.080, 0.001), (0.088, 0.108), (0.150, 0.146), (0.212, 0.166), (0.216, 0.142), (0.275, 0.164), (0.350, 0.190), (0.342, 0.166), (0.300, 0.110), (0.280, 0.001)]
TILT = math.radians(32)
LIPS = (3, 6)
STEP = 1 / (len(BIG) - 1)


def tilt(P, side):
    """Made mouth-out along the arm, then tipped to sit half mouth-down on the shoulder: they follow only half the arm's swing."""
    x, z = side * P[..., 0] - 0.20, P[..., 2] - 1.52
    return xyz(side * (0.236 + x * math.cos(TILT) + z * math.sin(TILT)), P[..., 1], 1.522 - x * math.sin(TILT) + z * math.cos(TILT))


def slab_shape(x, r, ang, side):
    """Round the arm: `ang` 0 to the front, 90 up. A square block, flat below against the ribs."""
    q = squared(ang, 5)
    c, s = np.cos(ang) * q, np.sin(ang) * q
    return tilt(xyz(side * (x + 0.10 * r * s), -0.92 * r * c, 1.500 + np.where(s > 0, 0.98, 0.60) * r * s), side)


def shoulder(rows, side):
    f = profile([(i * STEP, *q) for i, q in enumerate(rows)])

    def fn(u, v, fine):
        x, r = f(v)
        ang = (u + 0.125) * 2 * PI
        if fine:
            r = r + (r > 0.03) * 0.003 * noise2(np.sin(ang) * 4 + side, np.cos(ang) * 4 + x * 18, 7)
        return slab_shape(x, r, ang, side)
    return fn


def paint_shoulder(side):
    def paint(u, v, P, N):
        # In play the arm hangs: light it as if up were halfway between its up and the neck.
        L = np.stack([N[..., 0] * 0.2, N[..., 1], np.clip(0.80 * N[..., 2] - 0.60 * side * N[..., 0], -1, 1)], -1)
        w = v / STEP
        p = slabs(Paint(u.shape, BLACK), P, L, 0.46 * sm(1.0, 2.0, w) * sm(3.2, 2.0, w) * sm(-0.2, 0.7, np.sin((u + 0.125) * 2 * PI)) * (1.2 if side < 0 else 0.8))
        for l in LIPS:
            line = np.abs(w - l + 0.42) < 0.10
            p.put(line, SILVER, 0.95).put(np.abs(w - l + 0.60) < 0.045, SOOT, 0.7)
            p.put(np.abs(w - l) < 0.09, 0x8f99a5, 0.7)
            p.put((w > l + 0.25) & (w < l + 1.0), SOOT, 0.7)
        # A joint down the middle of each side.
        j = np.abs(((u + 0.125) * 4 + 0.5) % 1.0 - 0.5)
        p.put((j < 0.012) & (w < 6), SOOT, 0.6)
        # A small seal on the upper slab's top, silver.
        top = ((u + 0.125) * 4 - 1.0) * 0.165 * 1.35
        p.put((w > 4.2) & (w < 5.7) & seal_mask(top, (w - 5.0) * 0.062, 0.043), SILVER, 0.95)
        return p.put(w > 6.9, SOOT, 0.9).c
    return paint


def shoulder_weights(side):
    s = 'L' if side > 0 else 'R'
    return lambda p: {f'upperArm_{s}': 0.58, 'spine': 0.42}


SHOULDER_US = np.array([0, 0.06, 0.19, 0.25, 0.31, 0.44, 0.50, 0.56, 0.69, 0.75, 0.81, 0.94, 1.0])
for nm, rows, side, size in (('shoulder_R', BIG, -1, (400, 210)), ('shoulder_L', SMALL, 1, (340, 180))):
    add(nm, shoulder(rows, side), SHOULDER_US, len(rows) - 1, size, paint_shoulder(side), shoulder_weights(side), axis=lambda P, side=side: np.array([side * 0.27, 0, 1.47]))
    # Ice hanging from its lip once the arm is down.
    x, r = rows[6]
    for k, (deg, h) in enumerate([(100, 0.070), (76, 0.045), (56, 0.085), (120, 0.050)]):
        a = np.array(math.radians(deg))
        foot = np.reshape(slab_shape(np.array(x - 0.008), np.array(r - 0.010), a, side), 3)
        at = [foot + d * np.array([side * 0.45, 0, -0.89]) for d in (0.0, 0.4 * h, h)]
        add(f'{nm}_ice{k}', tube(at, [(0.014, 0.014), (0.009, 0.009), (0.0006, 0.0006)], (0, 1, 0)), 4, [0, 0.4, 1], (18, 28), lambda u, v, P, N: ice(Paint(u.shape, 0xffffff), P, N).c, shoulder_weights(side), ao=0.2)

# ================================================================ arms
SLEEVE = profile([(0.12, 0.078, 0.076), (0.26, 0.084, 0.080), (0.38, 0.076, 0.072), (0.48, 0.068, 0.068), (0.56, 0.070, 0.066), (0.66, 0.056, 0.056)])


def sleeve(u, v, fine):
    x = 0.12 + v * 0.54
    a, b = SLEEVE(x)
    ang = u * 2 * PI
    d = 0.004 * np.cos(x * 105) if fine else 0
    return xyz(x, (a + d) * np.cos(ang), 1.52 + (b + d) * np.sin(ang))


def paint_sleeve(u, v, P, N):
    p = Paint(u.shape, 0x4d5460)
    p.put(sm(-0.6, -1.0, np.cos(P[..., 0] * 105)), SOOT, 0.7)
    return cloth(p, P, 0.09).c


add('sleeve', sleeve, 10, [0, 0.35, 0.60, 0.70, 0.80, 1.0], (130, 170), paint_sleeve, arm_weights, mirror=True)
# Along v: from the wrist up its outside to the square mouth, then back in.
CUFF = [(0.785, 0.044), (0.768, 0.052), (0.700, 0.066), (0.625, 0.082), (0.545, 0.100), (0.540, 0.090), (0.600, 0.060)]
cuff_f = profile([(i / 6, *q) for i, q in enumerate(CUFF)])


def cuff(u, v, fine):
    x, r = cuff_f(v)
    ang = (u + 0.125) * 2 * PI
    q = 1 + (squared(ang, 5) - 1) * sm(0.77, 0.70, x)
    s = np.sin(ang) * q
    return xyz(x - 0.020 * sm(0.70, 0.56, x) * s, r * 0.90 * np.cos(ang) * q, 1.522 + 0.94 * r * s)


def paint_cuff(u, v, P, N):
    p = slabs(Paint(u.shape, BLACK), P, N, 0.52 * gauss(v - 0.66, 0.08))
    p.put(np.abs(v - 0.585) < 0.022, SILVER, 0.95).put(np.abs(v - 0.545) < 0.010, SOOT, 0.7)
    p.put(np.abs(v - 0.20) < 0.018, SILVER, 0.8)
    x = ((u + 0.125) * 4) % 1.0 - 0.5
    p.put((np.abs(x) < 0.035) & (v > 0.20) & (v < 0.585), SILVER, 0.8)
    return p.put(v > 0.80, SOOT, 0.9).c


add('cuff', cuff, SHOULDER_US, [0, 0.17, 0.33, 0.5, 0.67, 0.83, 1.0], (180, 130), paint_cuff, lambda p: bc.blend({'forearm_L': 1}, {'hand_L': 1}, bc.smooth(0.755, 0.79, p.x)), mirror=True)


def paint_hand(u, v, P, N):
    p = metal(Paint(u.shape, 0x6a717c), P, N, 1.0, 0.0)
    lame = (v * 5.0) % 1.0
    p.put(sm(0.16, 0.04, lame), SOOT, 0.85).put(gauss(lame - 0.28, 0.08), 0xc4ccd4, 0.45)
    return rime(p, P, 0.36 * sm(1.54, 1.57, P[..., 2])).c


M.hands(paint_hand, size=1.36, segs=4)

# ================================================================ greaves and sabatons


def paint_greave(u, v, P, N):
    z = P[..., 2]
    p = slabs(Paint(u.shape, BLACK), P, N, 0.55 * sm(0.17, 0.05, z))
    for zz in (0.13, 0.36):
        p.put(np.abs(z - zz) < 0.006, SILVER, 0.85).put(np.abs(z - zz - 0.012) < 0.004, SOOT, 0.7)
    return p.c


add('greave', tube([(0.1, 0.006, 0.045), (0.1, 0.006, 0.12), (0.1, 0.012, 0.30), (0.1, 0.000, 0.46)], [(0.066, 0.070), (0.058, 0.064), (0.080, 0.084), (0.060, 0.062)], (0, 1, 0), sup=3.4),
    12, 3, (130, 130), paint_greave, bc.leg_weights, mirror=True)


def paint_sabaton(u, v, P, N):
    p = metal(Paint(u.shape, 0x565d68), P, N, 1.0, 0.0)
    lame = (v * 6.5) % 1.0
    p.put(sm(0.15, 0.04, lame), SOOT, 0.85).put(gauss(lame - 0.27, 0.09), 0xb0b9c2, 0.45)
    p.put(P[..., 2] < 0.015, SOOT)
    return rime(p, P, 0.42 * sm(0.09, 0.02, P[..., 2])).c


M.feet(paint_sabaton, width=1.55, length=1.08, height=1.25, size=(130, 90))

# ================================================================ the head: a collar of slabs, a door frame, and a blank silver plate
COLLAR = profile([(0, 0.150, 0.130, 1.500), (0.45, 0.176, 0.158, 1.590), (0.52, 0.176, 0.158, 1.596), (0.60, 0.160, 0.142, 1.592), (1.0, 0.110, 0.100, 1.520)])


def collar(u, v, fine):
    t = turn(u)
    rx, ry, z = COLLAR(v)
    k = 1 + 0.75 * (squared(t, 5) - 1)
    # Low in front of the chin, high at his nape.
    dip = sm(0.3, 1.0, np.cos(t)) * 0.040 - 0.030 * sm(0.2, 1.0, -np.cos(t))
    return ring(t, rx * k, ry * k, 0.008, z - dip * sm(1.50, 1.59, z))


def paint_collar(u, v, P, N):
    p = slabs(Paint(u.shape, BLACK), P, N, 0.60 * gauss(v - 0.50, 0.06))
    p.put(np.abs(v - 0.36) < 0.030, SILVER, 0.95).put(np.abs(v - 0.30) < 0.012, SOOT, 0.7)
    p.put(np.abs(((u * 8) % 1) - 0.5) > 0.485, SOOT, 0.7)
    return p.put(v > 0.62, SOOT, 0.85).c


add('collar', collar, 16, [0, 0.45, 0.52, 0.60, 1.0], (300, 90), paint_collar, bc.trunk_weights, axis=lambda P: np.array([0, 0, 1.5]))

HELM = profile([(0, 0.092, 0.088, 1.560), (0.35, 0.106, 0.098, 1.660), (0.74, 0.116, 0.110, 1.770), (0.80, 0.122, 0.118, 1.790), (0.88, 0.118, 0.114, 1.812), (1.0, 0.001, 0.001, 1.822)])


def helm(u, v, fine):
    t = turn(u)
    rx, ry, z = HELM(v)
    k = squared(t, 5)
    P = ring(t, rx * k, ry * k, 0.014, z)
    return P


def paint_helm(u, v, P, N):
    t = turn(u)
    p = slabs(Paint(u.shape, BLACK), P, N, 0.50 * sm(0.80, 0.92, v))
    p.put((np.abs(v - 0.70) < 0.018), SILVER, 0.9).put(np.abs(v - 0.755) < 0.012, SOOT, 0.7)
    p.put((np.abs(np.abs(t) - PI / 2) < 0.03) & (v < 0.7), SILVER, 0.6)
    return p.put((np.cos(t) > 0.55) & (v < 0.72), SOOT, 0.95).c


add('helm', helm, 16, [0, 0.35, 0.74, 0.80, 0.88, 1.0], (240, 130), paint_helm, head_w)


def box(rows, y0, y1, bevel=0.010):
    """A leaning slab with its face to -Y: `rows` are the corners of its face, (x, z) going round; it is `y0` deep in front, `y1` behind."""
    ring_ = np.array(rows, float)
    mid = ring_.mean(0)

    def fn(u, v, fine):
        n = len(ring_)
        q = np.stack([np.interp(u * n, np.arange(n + 1), np.append(ring_[:, k], ring_[0, k])) for k in (0, 1)], -1)
        k = np.interp(v, [0, 0.4, 0.55, 1.0], [0.0, 0.0, bevel, 1.0])
        y = np.interp(v, [0, 0.4, 0.55, 1.0], [y1, y0 + bevel, y0, y0])
        d = mid - q
        far = np.maximum(np.linalg.norm(d, axis=-1), 1e-9)
        q = q + d * np.where(v > 0.99, 1.0, np.minimum(k / far, 1.0) * (v <= 0.55) + (v > 0.55) * (bevel / far + (1 - bevel / far) * (v - 0.55) / 0.45))[..., None]
        return xyz(q[..., 0], y, q[..., 1])
    return fn


BOX_V = [0, 0.4, 0.55, 1.0]


def paint_frame(u, v, P, N):
    p = slabs(Paint(u.shape, BLACK), P, N, 0.62 * sm(1.808, 1.826, P[..., 2]))
    p.put(sm(0.57, 0.46, v) * sm(0.36, 0.46, v), 0x99a3ae, 0.6)
    return p.c


def lintel_face(u, v, fine):
    z = 1.776 + v * 0.052
    return xyz((u * 2 - 1) * (0.143 - 0.010 * v), -0.1668, z)


def paint_lintel_face(u, v, P, N):
    x, z = P[..., 0], P[..., 2] - 1.801
    p = slabs(Paint(u.shape, 0x5c6470), P, N, 0.60 * sm(0.55, 1.0, v) + 0.25 * sm(-0.05, -0.14, x))
    ax = np.abs(x)
    p.put((np.abs(z) < 0.0042) & (ax < 0.112) & (ax > 0.028) | (np.abs(ax - 0.112) < 0.004) & (np.abs(z) < 0.012), SILVER)
    p.put(seal_mask(x, z, 0.0205), 0xe6edf1)
    return p.put((np.abs(u - 0.5) > 0.485) | (np.abs(v - 0.5) > 0.46), 0x98a2ad, 0.6).c


add('lintel_face', lintel_face, 1, 1, (220, 44), paint_lintel_face, head_w, closed=False, axis=lambda P: np.array([0, 0, 1.80]), ao=0.3)


add('lintel', box([(-0.148, 1.772), (0.148, 1.772), (0.138, 1.832), (-0.138, 1.832)], -0.166, 0.0), 8, BOX_V, (230, 60), paint_frame, head_w, axis=lambda P: np.array([0, -0.08, 1.80]), ao=0.5)


def paint_jamb(u, v, P, N):
    p = slabs(Paint(u.shape, BLACK), P, N, 0.30 * sm(0.0, 0.03, P[..., 0]))
    p.put(sm(0.57, 0.46, v) * sm(0.36, 0.46, v), 0x99a3ae, 0.6)
    return p.c


add('jamb', box([(0.088, 1.572), (0.132, 1.572), (0.122, 1.776), (0.090, 1.776)], -0.132, 0.02), 4, BOX_V, (60, 130), paint_jamb, head_w, mirror=True, axis=lambda P: np.array([0.108, -0.06, 1.67]), ao=0.5)



def jamb_face(u, v, fine):
    z = 1.577 + v * 0.194
    lo, hi = 0.0900 + 0.002 * v, 0.1290 - 0.0095 * v
    return xyz(lo + u * (hi - lo), -0.1328, z)


def paint_jamb_face(u, v, P, N):
    p = slabs(Paint(u.shape, 0x4c535f), P, N, 0.55 * sm(0.22, 0.0, v))
    p.put((np.abs(u - 0.5) < 0.09) & (v > 0.06) & (v < 0.94), SILVER, 0.95).put((np.abs(((v * 5) % 1) - 0.5) < 0.05) & (np.abs(u - 0.5) < 0.24), SILVER, 0.95)
    return p.put(np.abs(u - 0.5) > 0.44, 0x98a2ad, 0.55).c


add('jamb_face', jamb_face, 1, 1, (36, 130), paint_jamb_face, head_w, mirror=True, closed=False, axis=lambda P: np.array([0.108, 0, 1.67]), ao=0.4)

FACE = profile([  # z: half width, how far forward its middle is
    (1.562, 0.020, 0.140), (1.575, 0.046, 0.144), (1.610, 0.068, 0.150), (1.660, 0.081, 0.153), (1.710, 0.086, 0.152), (1.750, 0.084, 0.147), (1.785, 0.078, 0.140)])
FACE_Z = np.array([1.562, 1.576, 1.605, 1.645, 1.685, 1.725, 1.785])
SEAL_Z = 1.700


def face_cut(x, z):
    """What is cut in it: one slit from edge to edge, and over its middle the order's ring in a ring. (slit, rings), as masks."""
    r = np.hypot(x, z)
    slit = (np.abs(z) < 0.0072 * (1 - 0.35 * np.clip(np.abs(x) / 0.08, 0, 1))) & (np.abs(x) < 0.074) & (r > 0.0165)
    return slit, (np.abs(r - 0.0400) < 0.0036) | (np.abs(r - 0.0150) < 0.0034)


def plate(u, v, fine):
    z = 1.562 + v * (1.785 - 1.562)
    w, f = FACE(z)
    a = u * 2 - 1
    x = w * np.sin(a * 1.35) / math.sin(1.35)
    y = -f + 0.066 * np.abs(a) ** 2.4
    if fine:
        slit, rings = face_cut(x, z - SEAL_Z)
        y = y + 0.0035 * (slit | rings) - 0.0030 * sm(0.80, 0.86, np.abs(a)) - 0.0012 * noise(xyz(x, 0 * x, z), 34)
    return xyz(x, y, z)


def paint_plate(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    # Polished: a cold sky above, a hard dark horizon bent across it, pale ground below, all of it bowed by the plate.
    b = z - 1.640 - 2.6 * x ** 2 + 0.25 * x + 0.004 * noise(P, 26)
    p = Paint(u.shape, 0xa3aeb8)
    p.put(sm(0.14, 0.05, b), 0xd9e2e8, 0.9).put(gauss(b + 0.010, 0.010), 0x46515c, 0.85).put(sm(-0.018, -0.07, b), 0x7f8b97, 0.9)
    p.put(gauss(x + 0.050 - 0.10 * (z - 1.68), 0.006) * sm(1.59, 1.65, z), 0xffffff, 0.75)
    p.mul(1 + 0.04 * noise(P, 60)).put(noise(P * np.array([0.3, 1, 1.6]), 260) > 1.15, 0x77838f, 0.5)
    p.put(sm(0.3, 1.1, noise(P, 24) + 0.4 * noise(P, 90)), 0x5f6a75, 0.45)
    a = np.abs(u * 2 - 1)
    p.put(sm(0.80, 0.86, a), 0x5b6570, 0.75).put(np.abs(a - 0.82) < 0.014, SOOT, 0.7)
    slit, rings = face_cut(x, z - SEAL_Z)
    p.put(rings, 0x141c24)
    # The slit is lit from within, brightest by the rings, where the eyes would be.
    p.put(gauss(z - SEAL_Z, 0.015) * sm(0.082, 0.05, np.abs(x)) * sm(0.012, 0.02, np.abs(x)), 0x4c86a6, 0.45)
    p.put(slit, 0x123449).put(slit * sm(0.078, 0.034, np.abs(x)), GLOW).put(slit * gauss(np.abs(x) - 0.030, 0.012) * gauss(z - SEAL_Z, 0.005), 0xffffff)
    # Where the seal cracked, so did he: a black line from it down to the edge.
    d = z - SEAL_Z
    crack = np.abs(x - 0.010 + 0.55 * d + 0.004 * np.sin(d * 210) + 0.002 * np.sin(d * 540)) < 0.0014 * sm(-0.115, -0.03, d) + 0.0004
    p.put(crack & (d < -0.010), SOOT, 0.95)
    return rime(p, P, 0.62 * sm(1.605, 1.565, z) + 0.30 * sm(-0.03, -0.09, x) * sm(1.70, 1.62, z)).c


add('plate', plate, [0, 0.06, 0.18, 0.34, 0.5, 0.66, 0.82, 0.94, 1.0], (FACE_Z - 1.562) / (1.785 - 1.562), (260, 270), paint_plate, head_w, closed=False, axis=lambda P: np.array([0, 0.05, 1.68]), ao=0.25, bump=0.8)

# ================================================================ the keys, at his right hip


def pinned(x, y, z):
    return lambda p: robe_weights(Vector((x, y, z)))


w_keys = pinned(-0.20, -0.20, 0.90)
KEY_AT = np.array([-0.216, -0.236, 1.010])


def paint_key(u, v, P, N):
    p = metal(Paint(u.shape, BRASS), P, N, 1.0, 0.0)
    p.put(sm(0.5, 1.1, noise(P, 40)), 0x5e4526, 0.6).put(gauss(N[..., 2] - 0.5, 0.2) * 0.5, BRASS_LIGHT, 0.6)
    return p.c


def hoop(c, R, r, way, up, squash=1.0):
    """A ring round `c` in the plane of `way` and `up`."""
    way, up = np.array(way, float), np.array(up, float)
    way, up = way / np.linalg.norm(way), up / np.linalg.norm(up)
    n = np.cross(way, up)

    def fn(u, v, fine):
        a, b = u * 2 * PI, v * 2 * PI
        k = R + r * np.cos(b)
        return c + (k * np.cos(a) * squash)[..., None] * way + (k * np.sin(a))[..., None] * up + (r * np.sin(b))[..., None] * n

    def mid(P):
        d = P - c
        d = d - (d @ n)[..., None] * n
        return c + d / np.maximum(np.linalg.norm(d, axis=-1, keepdims=True), 1e-9) * R
    return fn, mid


ALONG = np.array([0.72, -0.69, 0.0])  # across the front of that hip
ALONG = ALONG / np.linalg.norm(ALONG)
OUT = np.array([-0.69, -0.72, 0.0])
fn, mid = hoop(KEY_AT, 0.056, 0.0085, ALONG, (0, 0, 1))
add('key_ring', fn, 10, 3, (90, 20), lambda u, v, P, N: metal(Paint(u.shape, IRON), P, N, 1.0, 0.1).c, w_keys, axis=mid, ao=0.6)
for i, (lean, length, off) in enumerate([(-0.20, 0.330, 0.016), (0.24, 0.255, 0.034)]):
    down = -math.cos(lean) * np.array([0, 0, 1.0]) + math.sin(lean) * ALONG
    side = np.cross(OUT, down)
    top = KEY_AT + (0, 0, -0.050) + OUT * off * 0.7
    bow = top + down * 0.040
    fn, mid = hoop(bow, 0.038, 0.0095, side, down)
    add(f'key{i}_bow', fn, 8, 3, (70, 20), paint_key, w_keys, axis=mid, ao=0.5)
    add(f'key{i}_shaft', tube([bow + down * 0.036, bow + down * 0.060, bow + down * 0.075, bow + down * (length - 0.05)], [(0.010, 0.010), (0.016, 0.016), (0.0095, 0.0095), (0.0095, 0.0095)], OUT), 5, 3, (24, 70), paint_key, w_keys, ao=0.5)
    for j, (at, long_) in enumerate([(0.62, 0.050), (0.80, 0.040)]):
        a = bow + down * (length * at)
        add(f'key{i}_bit{j}', tube([a, a + side * long_ * 0.9, a + side * long_], [(0.0145, 0.0085), (0.0165, 0.0085), (0.001, 0.001)], OUT, sup=5), 4, [0, 0.9, 1], (24, 24), paint_key, w_keys, ao=0.5)

result = M.finish()
