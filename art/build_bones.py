"""
Generates the Old Bones Body: a turnkey who died at his post and never left it. A great grinning skull with the ferryman's coin still in one
eye, an open cage of ribs, a Team-coloured cowl and half cape, a ragged kilt, and the ring of keys he will not give up.

    python art/build_bones.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('bones')
add = M.add

# ---- colours (sRGB)
BONE, BONE_DARK, BONE_LIGHT, MARROW = 0xd8c69c, 0x6e5030, 0xf8ecca, 0x2a1a12
IRON, HIDE, HIDE_DARK = 0x74706c, 0x5c3c26, 0x2c1a10
BRASS, BRASS_LIGHT, BRASS_DARK = 0xc4963e, 0xf6d88a, 0x5c3c16
MUD = 0x54473a
HEAD = bc.rigid('head')


def bone(P, dark=0.0):
    """Old bone: yellowed, stained in slow patches, pitted, with hairline cracks."""
    p = Paint(P.shape[:-1], BONE)
    p.put(sm(0.0, 1.1, fbm(P, 11)), BONE_LIGHT, 0.55)
    p.put(sm(0.1, 1.2, fbm(P + 3, 15)), 0x9c7644, 0.55)
    p.put(sm(0.75, 1.1, noise(P, 170)), BONE_DARK, 0.45)
    p.put(gauss(noise(P, 24), 0.030) * sm(0.0, 0.5, noise(P + 7, 13)), MARROW, 0.65)
    return p.put(1.0, BONE_DARK, dark) if dark else p


def bone_paint(ends=0.35, dark=0.0):
    """A long bone: stained toward its two ends, lit along its top."""
    def paint(u, v, P, N):
        p = bone(P, dark)
        p.put(np.maximum(sm(0.16, 0.0, v), sm(0.84, 1.0, v)), BONE_DARK, ends)
        p.put(sm(0.0, -0.9, N[..., 2]), BONE_DARK, 0.25)
        return p.c
    return paint


def pits(u, v, P, fine):
    return 0.0016 * noise(P, 90) - 0.0025 * gauss(noise(P, 24), 0.05) if fine else 0 * u


# ================================================================ the spine, a stack of vertebrae
SPINE_Z = np.linspace(0.98, 1.615, 14)


def spine(u, v, fine):
    z = 0.98 + v * 0.64
    t = turn(u)
    y = np.interp(z, [0.98, 1.10, 1.25, 1.40, 1.52, 1.62], [0.040, 0.020, 0.040, 0.075, 0.055, 0.020])
    k = np.cos(2 * PI * (z - 0.98) / 0.0985)
    r = 0.036 + 0.009 * k + (0.003 * np.cos(4 * PI * (z - 0.98) / 0.0985) if fine else 0)
    back = sm(-0.5, -1.0, np.cos(t))
    return ring(t, r * (1 + 0.45 * gauss(np.abs(np.sin(t)) - 1, 0.25) * (k > 0)), r + 0.020 * back * np.clip(k, 0, 1), y, z)


def paint_spine(u, v, P, N):
    k = np.cos(2 * PI * v * 0.64 / 0.0985)
    return bone(P).put(sm(0.0, -0.9, k), MARROW, 0.75).c


add('spine', spine, 8, 13 * 1, (90, 230), paint_spine, bc.trunk_weights)

# ================================================================ the ribs: open, and one of them broken
RIBS = [  # z at the back, half width, how far forward, z in front
    (1.525, 0.098, -0.072, 1.500), (1.488, 0.134, -0.106, 1.452), (1.446, 0.158, -0.126, 1.400), (1.402, 0.172, -0.134, 1.345), (1.356, 0.174, -0.128, 1.292), (1.308, 0.164, -0.100, 1.245)]
SPINE_W = bc.rigid('spine')
for i, (zb, w, yf, zf) in enumerate(RIBS):
    end = 0.026 if i < 4 else 0.050 + 0.020 * (i - 4)
    path = [(0.012, 0.088, zb), (w * 0.62, 0.112, zb + 0.004), (w, 0.030, zb - 0.030), (w * 0.90, yf * 0.62, zf - 0.022), (w * 0.52, yf, zf - 0.016), (end, yf - 0.002, zf + 0.004)]
    radii = [(0.008, 0.011), (0.009, 0.015), (0.009, 0.0165), (0.009, 0.0165), (0.009, 0.0145), (0.0085, 0.012)]
    if i in (4, 5):
        radii[-1] = (0.001, 0.001)
    k = dict(us=5, vs=[0, 0.18, 0.36, 0.54, 0.70, 0.86, 1.0], size=(34, 150), weights=SPINE_W)
    if i == 3:  # an old wound: snapped short on his right
        add('rib3', tube(path, radii, (0, 0, 1)), k['us'], k['vs'], k['size'], bone_paint(0.45), SPINE_W)
        f = tube(path, radii, (0, 0, 1))
        add('rib3_stump', lambda u, v, fine, f=f: (f(u, v * 0.60, fine) * (1 - sm(0.90, 1.0, v)[..., None]) + f(u * 0, v * 0 + 0.62, False) * sm(0.90, 1.0, v)[..., None]) * np.array([-1, 1, 1]),
            5, [0, 0.3, 0.6, 0.88, 1.0], (34, 90), lambda u, v, P, N: bone(P).put(sm(0.82, 0.95, v), MARROW, 0.8).c, SPINE_W)
    else:
        add(f'rib{i}', tube(path, radii, (0, 0, 1)), k['us'], k['vs'], k['size'], bone_paint(0.45), SPINE_W, mirror=True)

add('sternum', tube([(0, -0.066, 1.515), (0, -0.098, 1.480), (0, -0.126, 1.420), (0, -0.138, 1.350), (0, -0.128, 1.290)],
                    [(0.030, 0.008), (0.027, 0.012), (0.019, 0.012), (0.022, 0.011), (0.002, 0.002)], (0, -1, 0)), 7, 5, (60, 110), bone_paint(0.2), SPINE_W)


def girdle(p):
    return bc.blend(SPINE_W(p), {'upperArm_L': 1}, bc.smooth(0.08, 0.21, p.x) * 0.55)


add('clavicle', tube([(0.014, -0.074, 1.518), (0.070, -0.076, 1.540), (0.130, -0.042, 1.552), (0.196, -0.008, 1.556)], [(0.013, 0.012), (0.011, 0.010), (0.012, 0.011), (0.017, 0.013)], (0, 0, 1)),
    6, 4, (50, 90), bone_paint(0.3), girdle, mirror=True)
add('scapula', tube([(0.196, 0.018, 1.552), (0.165, 0.088, 1.530), (0.122, 0.122, 1.460), (0.098, 0.128, 1.360)], [(0.018, 0.014), (0.040, 0.010), (0.044, 0.009), (0.002, 0.002)], (0, 1, 0)),
    7, 4, (70, 80), bone_paint(0.2), girdle, mirror=True)

# ---- the hips, standing up out of the kilt
add('hip', tube([(0.020, 0.075, 1.040), (0.086, 0.074, 1.110), (0.146, 0.020, 1.122), (0.136, -0.056, 1.085), (0.090, -0.084, 1.020)],
                [(0.018, 0.034), (0.013, 0.036), (0.014, 0.034), (0.015, 0.024), (0.012, 0.014)], (0, 0, 1)), 7, 6, (70, 110), bone_paint(0.35), bc.rigid('hips'), mirror=True)

# ================================================================ arms
HUMERUS = displaced(tube([(0.176, 0, 1.524), (0.206, 0, 1.532), (0.250, 0, 1.522), (0.330, 0, 1.520), (0.420, 0, 1.520), (0.475, 0, 1.520), (0.505, 0, 1.520)],
                         [(0.012, 0.012), (0.041, 0.040), (0.025, 0.026), (0.0185, 0.019), (0.021, 0.021), (0.037, 0.028), (0.020, 0.018)], (0, 0, 1)), pits)
add('humerus', HUMERUS, 8, [0, 0.10, 0.22, 0.45, 0.72, 0.90, 1.0], (90, 210), bone_paint(), arm_weights, mirror=True)
FORE = bc.rigid('forearm_L')
add('ulna', displaced(tube([(0.480, 0.020, 1.520), (0.512, 0.026, 1.520), (0.550, 0.024, 1.518), (0.650, 0.024, 1.512), (0.750, 0.016, 1.518), (0.775, 0.012, 1.520)],
                           [(0.010, 0.010), (0.023, 0.024), (0.015, 0.015), (0.011, 0.012), (0.014, 0.014), (0.009, 0.009)], (0, 0, 1)), pits), 7, 6, (60, 150), bone_paint(), FORE, mirror=True)
add('radius', displaced(tube([(0.505, -0.014, 1.524), (0.525, -0.018, 1.524), (0.560, -0.016, 1.524), (0.650, -0.024, 1.534), (0.745, -0.014, 1.526), (0.778, -0.010, 1.526)],
                             [(0.010, 0.010), (0.019, 0.019), (0.012, 0.012), (0.012, 0.012), (0.020, 0.018), (0.012, 0.012)], (0, 0, 1)), pits), 7, 6, (60, 150), bone_paint(), FORE, mirror=True)


def shackle(u, v, fine):
    a, b = u * 2 * PI, (v - 0.5) * PI * 1.1
    r = 0.047 + 0.010 * np.cos(b)
    return xyz(0.690 + 0.024 * np.sin(b), r * np.cos(a), 1.520 + r * np.sin(a))


def paint_iron(u, v, P, N):
    return metal(Paint(u.shape, IRON), P, N, 0.9, 0.45).put(np.abs(np.abs(v - 0.5) - 0.34) < 0.05, 0x2c2622, 0.7).c


def right(fn):
    return lambda u, v, fine: fn(u, v, fine) * np.array([-1, 1, 1])


add('shackle', right(shackle), 10, [0, 0.25, 0.5, 0.75, 1.0], (120, 34), paint_iron, bc.rigid('forearm_R'))


def paint_hand(u, v, P, N):
    p = bone(P)
    k = np.abs((v * 3 + 0.5) % 1 - 0.5)
    p.put(gauss(k, 0.09), MARROW, 0.65)
    return p.put(sm(0.0, -0.9, N[..., 2]), BONE_DARK, 0.25).c


M.hands(paint_hand, size=1.06, fingers=[(-0.034, 0.0088, 1.06), (-0.0115, 0.0092, 1.12), (0.0115, 0.0088, 1.06), (0.033, 0.0080, 0.98)], segs=6)

# ================================================================ legs
add('femur', displaced(tube([(0.112, 0, 1.000), (0.112, 0, 0.950), (0.106, -0.006, 0.840), (0.102, -0.006, 0.700), (0.100, 0, 0.600), (0.100, 0, 0.555), (0.100, 0, 0.520)],
                            [(0.012, 0.012), (0.026, 0.026), (0.020, 0.021), (0.021, 0.022), (0.036, 0.032), (0.046, 0.040), (0.024, 0.022)], (0, 1, 0)), pits), 8,
    [0, 0.12, 0.38, 0.64, 0.82, 0.93, 1.0], (90, 170), bone_paint(), lambda p: {'thigh_L': 1.0}, mirror=True)
add('patella', slab((0.100, -0.048, 0.545), (0.026, 0.015, 0.030), 2.4), 7, SLAB_V, (44, 44), lambda u, v, P, N: bone(P).c, lambda p: {'thigh_L': 0.5, 'shin_L': 0.5}, mirror=True)
SHIN = bc.rigid('shin_L')
add('tibia', displaced(tube([(0.098, 0, 0.535), (0.098, 0, 0.500), (0.096, -0.004, 0.440), (0.096, -0.004, 0.280), (0.095, 0, 0.130), (0.093, 0, 0.085), (0.096, 0, 0.050)],
                            [(0.024, 0.020), (0.043, 0.037), (0.025, 0.028), (0.018, 0.021), (0.022, 0.022), (0.032, 0.030), (0.018, 0.018)], (0, 1, 0)), pits), 8,
    [0, 0.09, 0.24, 0.52, 0.82, 0.92, 1.0], (90, 220), lambda u, v, P, N: dirt(bone(P), P, 0.22, MUD, 0.5).c, SHIN, mirror=True)
add('fibula', tube([(0.138, 0.020, 0.480), (0.142, 0.018, 0.400), (0.138, 0.014, 0.250), (0.130, 0.010, 0.085)], [(0.013, 0.013), (0.009, 0.009), (0.009, 0.009), (0.016, 0.016)], (0, 1, 0)),
    5, 4, (40, 130), lambda u, v, P, N: dirt(bone(P, 0.15), P, 0.22, MUD, 0.5).c, SHIN, mirror=True)
foot_paint = lambda u, v, P, N: dirt(bone(P).put(gauss(np.abs((v * 4) % 1 - 0.5), 0.12) * (v > 0.4), MARROW, 0.6), P, 0.10, MUD, 0.4).c
add('heel', tube([(0.1, 0.070, 0.028), (0.1, 0.050, 0.034), (0.1, 0.005, 0.054), (0.1, -0.050, 0.050), (0.102, -0.082, 0.032)], [(0.004, 0.004), (0.026, 0.030), (0.034, 0.036), (0.036, 0.024), (0.020, 0.010)], (0, 0, 1)),
    8, 5, (70, 70), lambda u, v, P, N: dirt(bone(P), P, 0.10, MUD, 0.4).c, bc.foot_weights, mirror=True)
for i, (x0, x1, y1, r) in enumerate([(0.078, 0.066, -0.206, 0.0135), (0.093, 0.094, -0.212, 0.0100), (0.108, 0.120, -0.200, 0.0095), (0.122, 0.146, -0.180, 0.0090)]):
    add(f'toe{i}', tube([(x0, -0.050, 0.048), ((x0 + x1) / 2, -0.110, 0.034), (x1, y1 * 0.80, 0.022), (x1, y1 * 0.92, 0.024), (x1 + 0.002, y1 - 0.012, 0.008)],
                        [(r, r), (r * 0.8, r * 0.8), (r * 1.25, r * 1.2), (r, r), (0.002, 0.002)], (0, 0, 1)), 5, [0, 0.3, 0.6, 0.82, 1.0], (28, 80), foot_paint, bc.foot_weights, mirror=True)

# ================================================================ the kilt (Team colour), in long rags
KILT = profile([(0.42, 0.262, 0.236, 0.018), (0.65, 0.228, 0.200, 0.012), (0.85, 0.196, 0.164, 0.006), (1.00, 0.166, 0.128, 0.0), (1.075, 0.152, 0.114, 0.0)])
KU = 34
rng = np.random.default_rng(11)
RAG = np.where(np.arange(KU + 1) % 2 == 0, -0.075, 0.055) * rng.uniform(0.45, 1.25, KU + 1) - 0.10 * np.sin(np.linspace(0, 2 * PI, KU + 1) - 0.5)
RAG[-1] = RAG[0]


def kilt_z(u, v):
    return 1.070 + (0.560 - 1.070) * v + np.interp(u, np.linspace(0, 1, KU + 1), RAG) * sm(0.55, 1.0, v)


def kilt_fold(t, v):
    return np.cos(8 * t + 0.8 * np.sin(2 * t + 1) + 1.2 * v)


def kilt(u, v, fine):
    t, z = turn(u), kilt_z(u, v)
    rx, ry, y0 = KILT(z)
    d = 0.019 * sm(0.0, 0.7, v) * kilt_fold(t, v)
    if fine:
        d = d + 0.005 * np.cos(38 * t) * sm(0.30, 0.0, v) + 0.006 * noise2(t * 5, z * 4, 3) + 0.003 * noise2(t * 16, z * 12, 4)
    return ring(t, rx + d, ry + d, y0, z)


def team_rag(p, P):
    """Moth holes, bleached threads and old stains."""
    cloth(p, P, 0.09)
    p.put(sm(0.5, 1.2, fbm(P, 10)), 0x74695a, 0.40)
    return p.put(noise(P, 34) > 1.12, 0x2c2622, 0.85)


def paint_kilt(u, v, P, N):
    t, z = turn(u), kilt_z(u, v)
    p = Paint(u.shape, 0xe6e6e6)
    s = np.floor(u * 17)
    p.mul(1 - 0.16 * (s % 2))  # broad woven stripes
    band = np.abs(v - 0.60) < 0.055
    p.put(band, 0x707070).put(np.abs(np.abs(v - 0.60) - 0.052) < 0.006, TEAM_LIGHT, 0.8)
    p.put(band & knot(u * 30, np.clip((v - 0.555) / 0.09, 0, 1)), TEAM_LIGHT, 0.9)
    p.mul(1 - 0.28 * sm(0.1, 0.7, v) * sm(0.2, -1.0, kilt_fold(t, v)))
    team_rag(p, P)
    return p.put(sm(0.80, 1.0, v + 0.08 * noise(P, 30)), 0x6a6054, 0.55).c


add('kilt', kilt, KU, [0, 0.2, 0.45, 0.7, 0.86, 1.0], (480, 260), paint_kilt, robe_weights, team=True)


def belt(u, v, fine):
    t = turn(u)
    b = 0.012 + 0.005 * np.sin(PI * v)
    return ring(t, 0.156 + b, 0.118 + b, 0, 1.062 + 0.058 * (v - 0.5) - 0.018 * np.sin(t - 0.4))


def paint_belt(u, v, P, N):
    p = leather(Paint(u.shape, HIDE), P)
    p.put(np.abs(np.abs(v - 0.5) - 0.42) < 0.05, HIDE_DARK, 0.85)
    s = (u * 26) % 1 - 0.5
    q = np.hypot(s * 0.040, (v - 0.5) * 0.058)
    return p.put(q < 0.0095, BRASS_DARK).put(q < 0.0075, BRASS).put(np.hypot(s * 0.04 + 0.002, (v - 0.62) * 0.058) < 0.0028, BRASS_LIGHT).c


BELT_W = bc.rigid('hips')
add('belt', belt, 22, [0, 0.12, 0.88, 1.0], (380, 40), paint_belt, robe_weights)


def paint_buckle(u, v, P, N):
    """A lock for a buckle: a brass plate with its keyhole."""
    x, z = P[..., 0], P[..., 2] - 1.069
    p = metal(Paint(u.shape, BRASS), P, N, 0.8, 0.15)
    q = np.maximum(np.abs(x) / 0.045, np.abs(z) / 0.050)
    p.put(np.abs(q - 0.80) < 0.05, BRASS_DARK, 0.9)
    return p.put((np.hypot(x, z - 0.010) < 0.0115) | ((np.abs(x) < 0.0045 - 0.10 * z) & (z < 0.008) & (z > -0.026)), 0x120c08).c


add('buckle', slab((0, -0.143, 1.069), (0.045, 0.014, 0.050), 5), 10, SLAB_V, (90, 90), paint_buckle, robe_weights)

# ================================================================ the ring of keys at his right hip
AT = np.array([-0.186, -0.075, 0.985])
KW = robe_weights(Vector(AT))
key_w = lambda p: KW
nx = np.array([-0.88, -0.47, 0.0])  # out from the hip
side = np.array([0.47, -0.88, 0.0])
UPZ = np.array([0, 0, 1.0])


def loop(c, r, w):
    def fn(u, v, fine):
        a, b = v * 2 * PI, u * 2 * PI
        k = (r + w * np.cos(b))[..., None]
        return c + side * np.cos(a)[..., None] * k + UPZ * np.sin(a)[..., None] * k + nx * (w * np.sin(b))[..., None]
    return fn


mid = lambda P: np.broadcast_to(P[:, :-1].mean(1, keepdims=True), P.shape)
add('ring', loop(AT, 0.070, 0.0080), 5, 14, (28, 200), lambda u, v, P, N: metal(Paint(u.shape, IRON), P, N, 1.0, 0.35).c, key_w, axis=mid)
for i, (ang, tilt, length, col) in enumerate([(-0.75, 0.20, 0.175, IRON), (0.0, -0.05, 0.215, BRASS), (0.75, -0.22, 0.155, IRON)]):
    top = AT + side * 0.070 * math.sin(ang) - UPZ * 0.070 * math.cos(ang) + nx * (0.010 * i)
    down = side * tilt - UPZ
    down = down / np.linalg.norm(down)
    kp = lambda u, v, P, N, col=col: metal(Paint(u.shape, col), P, N, 1.0, 0.30).c
    bow = top + down * 0.012
    add(f'bow{i}', loop(bow, 0.022, 0.0062), 4, 8, (22, 80), kp, key_w, axis=mid)
    add(f'shank{i}', tube([bow + down * 0.020, bow + down * 0.06, bow + down * length], [(0.0075, 0.0075), (0.0065, 0.0065), (0.0075, 0.0075)], nx), 5, [0, 0.5, 1.0], (24, 60), kp, key_w)
    cr = np.cross(down, nx)
    b = bow + down * (length - 0.022)
    add(f'bit{i}', tube([b, b + cr * 0.020, b + cr * 0.042], [(0.020, 0.005), (0.018, 0.005), (0.020, 0.005)], nx, sup=5), 6, 2, (30, 30),
        lambda u, v, P, N, col=col: metal(Paint(u.shape, col), P, N, 1.0, 0.30).put((np.abs(v - 0.62) < 0.12) & (np.abs(np.cos(u * 2 * PI)) < 0.5), 0x17110d).c, key_w)

# ================================================================ the cowl and the half cape (Team colour)


def cowl(u, v, fine):
    """A thick roll of cloth round his neck, sunk low in front and slung toward his left shoulder."""
    t, a = turn(u), v * 2 * PI
    lean = np.sin(t)
    R = 0.118 + 0.040 * np.abs(lean) + 0.014 * lean
    z = 1.560 - 0.052 * np.cos(t) + 0.010 * np.cos(2 * t) - 0.010 * lean
    tw = np.cos(3 * t + a) * 0.008
    w = 0.038 + 0.006 * np.cos(2 * t + 1) + tw
    if fine:
        w = w + 0.0055 * np.cos(5 * a + 4 * t + 1.5 * np.sin(3 * t)) + 0.003 * noise2(a * 3, t * 5, 5)
    rr = R + w * 1.10 * np.cos(a)
    return ring(t, rr, rr * 0.92, 0.012, z + w * 1.05 * np.sin(a))


def paint_cowl(u, v, P, N):
    t, a = turn(u), v * 2 * PI
    p = Paint(u.shape, 0xe6e6e6)
    p.mul(1 - 0.22 * sm(0.1, -1.0, np.cos(5 * a + 4 * t + 1.5 * np.sin(3 * t))))
    p.put(np.abs(np.sin((a + 0.5 * t) * 0.5 + 0.4)) < 0.07, TEAM_DARK, 0.6)
    return team_rag(p, P).c


def cowl_w(p):
    return bc.blend(bc.trunk_weights(p, neck=(1.62, 1.75)), {'upperArm_L' if p.x > 0 else 'upperArm_R': 1}, bc.smooth(0.10, 0.22, abs(p.x)) * 0.30)


add('cowl', cowl, 20, 7, (420, 130), paint_cowl, cowl_w, team=True, axis=lambda P: np.broadcast_to(P[:-1].mean(0, keepdims=True), P.shape))

CU = 14
TAT = np.where(np.arange(CU + 1) % 2 == 0, -0.110, 0.075) * rng.uniform(0.5, 1.3, CU + 1)


def cape(u, v, fine):
    """Off his left shoulder and down his back, longest at the outside."""
    a = u * 2 - 1
    z = 1.585 - v * 1.02 + np.interp(u, np.linspace(0, 1, CU + 1), TAT) * sm(0.6, 1.0, v) - 0.10 * u * v
    wide = np.interp(v, [0, 0.12, 0.35, 1.0], [0.110, 0.125, 0.130, 0.190])
    mid_ = np.interp(v, [0, 0.2, 1.0], [0.065, 0.080, 0.110])
    y = np.interp(v, [0, 0.12, 0.3, 0.6, 1.0], [0.110, 0.158, 0.182, 0.215, 0.305])
    wave = np.cos(3.5 * PI * a + 1.3 * v + 0.6)
    d = 0.026 * sm(0.05, 0.7, v) * wave
    if fine:
        d = d + 0.006 * noise2(a * 6, v * 5, 8) + 0.004 * np.cos(22 * a + 2 * v) * sm(0.35, 0.0, v)
    return xyz(mid_ + a * wide, y - np.interp(v, [0, 0.3, 1], [0.10, 0.10, 0.07]) * np.abs(a) ** 2.2 + d, z)


def paint_cape(u, v, P, N):
    a = u * 2 - 1
    p = Paint(u.shape, 0xe6e6e6)
    p.mul(1 - 0.26 * sm(0.05, 0.6, v) * sm(0.3, -1.0, -np.cos(3.5 * PI * a + 1.3 * v + 0.6)))
    edge = np.minimum(u, 1 - u)
    side_ = (edge > 0.025) & (edge < 0.105) & (v < 0.92)
    p.put(side_, 0x707070).put(side_ & runes(v * 22, (edge - 0.025) / 0.08, 1), TEAM_LIGHT, 0.85)
    # The mark of his gaol, a keyhole, faded on the middle of it.
    x, z = (u - 0.5) * 0.42, (0.46 - v) * 1.0
    r = np.hypot(x, z)
    p.put(np.abs(r - 0.088) < 0.010, 0x5a5a5a, 0.85)
    p.put((np.hypot(x, z - 0.022) < 0.027) | ((np.abs(x) < 0.013 - 0.22 * z) & (z < 0.012) & (z > -0.056)), 0x5a5a5a, 0.85)
    team_rag(p, P)
    return p.put(sm(0.78, 1.0, v + 0.08 * noise(P, 24)), 0x6a6054, 0.55).c


add('cape', cape, CU, [0, 0.10, 0.25, 0.45, 0.65, 0.84, 1.0], (290, 430), paint_cape, robe_weights, closed=False, team=True, axis=lambda P: np.array([0, -0.6, 1.2]))

# ================================================================ the skull
HEAD_ROWS = [  # z: half width, front, back
    (1.625, 0.052, 0.080, 0.050), (1.645, 0.060, 0.098, 0.070), (1.665, 0.070, 0.104, 0.092), (1.690, 0.082, 0.104, 0.112), (1.715, 0.090, 0.104, 0.126), (1.742, 0.104, 0.110, 0.140),
    (1.770, 0.101, 0.104, 0.134), (1.795, 0.084, 0.086, 0.112), (1.815, 0.056, 0.058, 0.074), (1.828, 0.001, 0.001, 0.001)]
Z0, Z1 = 1.625, 1.828
SOCKET = (0.0400, 1.7150)


def socket(ax, z):
    """0 in the middle of an eye hole, 1 at its rim: big, squared, drooping outward."""
    x, y = (ax - SOCKET[0]) / 0.0275, (z - SOCKET[1] + 0.16 * (ax - SOCKET[0])) / 0.0235
    return (np.abs(x) ** 2.6 + np.abs(y) ** 2.6) ** (1 / 2.6)


def nose_hole(ax, z):
    """0..1 inside the nose: an upside-down heart."""
    k = (1.692 - z) / 0.030
    return np.where((k > 0) & (k < 1.15), np.abs(ax - 0.0055 * sm(0.3, 1.0, k)) / (0.0015 + 0.0095 * np.clip(k, 0, 0.9)), 9) + 4 * np.clip(k - 0.95, 0, 1)


def relief(ax, z, front, fine):
    s = socket(ax, z)
    d = -0.030 * sm(1.0, 0.45, s)
    d = d + 0.012 * gauss(z - 1.7440 - 0.10 * (ax - 0.04), 0.0095) * sm(0.092, 0.05, ax) - 0.004 * gauss(ax, 0.010) * gauss(z - 1.742, 0.012)  # the brow
    d = d + 0.015 * gauss(ax - 0.060, 0.018) * gauss(z - 1.6830, 0.0100)  # the cheekbones
    d = d - 0.012 * gauss(ax - 0.058, 0.014) * gauss(z - 1.6560, 0.0130)
    d = d + 0.010 * gauss(ax, 0.0090) * gauss(z - 1.7060, 0.0140)  # what is left of the nose
    d = d - 0.016 * sm(1.0, 0.4, nose_hole(ax, z))
    d = d + 0.007 * gauss(ax, 0.034) * gauss(z - 1.6450, 0.0150)  # the teeth stand out
    if fine:
        q = np.abs((ax / 0.0118) % 1 - 0.5)
        d = d - 0.0035 * sm(0.36, 0.50, q) * sm(1.6545, 1.6490, z) * sm(0.056, 0.050, ax)
    return d


def paint_head(u, v, P, N):
    X, y, z = P[..., 0], P[..., 1], P[..., 2]
    x = np.abs(X)
    front = y < -0.02
    p = bone(P)
    p.put(front * gauss(x - 0.058, 0.016) * gauss(z - 1.656, 0.015), BONE_DARK, 0.65)
    p.put((~front) * gauss(np.hypot(y - 0.01, z - 1.735) - 0.055, 0.012), BONE_DARK, 0.30)
    p.put(front * gauss(z - 1.753, 0.006) * sm(0.09, 0.05, x), BONE_LIGHT, 0.6)
    p.put(front * gauss(x - 0.060, 0.015) * gauss(z - 1.689, 0.005), BONE_LIGHT, 0.7)
    s = socket(x, z)
    p.put(front * sm(1.30, 0.98, s), BONE_DARK, 0.85).put(front * sm(1.0, 0.82, s), 0x140c0a)
    # His right eye: a cold little light, a long way in.
    r = np.hypot(X + SOCKET[0], z - 1.7130)
    p.put(front * gauss(r, 0.0110), 0x4f8a78, 0.75).put(front & (r < 0.0052), 0xd8fff0)
    p.put(front * sm(1.35, 1.0, nose_hole(x, z)), BONE_DARK, 0.8).put(front * sm(1.05, 0.85, nose_hole(x, z)), 0x140c0a)
    # Teeth.
    row = front & (x < 0.056) & (z < 1.652)
    q = np.abs((x / 0.0118) % 1 - 0.5)
    p.put(row, 0xeadcae, 0.8).put(row & (z > 1.6475), 0x8a6238, 0.55).put(row * sm(0.38, 0.48, q), MARROW, 0.95)
    p.put(row & (np.floor(X / 0.0118) == 1), BRASS).put(row & (np.floor(X / 0.0118) == -3), MARROW, 0.95)
    # The blow that did it: a crack from the crown down over his right brow.
    zz = 1.822 - z
    c = X + 0.036 + 0.35 * zz - 0.008 * np.sign(np.sin(zz * 260)) * np.abs(np.sin(zz * 130))
    p.put(front * sm(0.0030, 0.0012, np.abs(c)) * (z > 1.748), MARROW, 0.95)
    p.put(front * sm(0.0020, 0.0010, np.abs(c + 0.55 * (z - 1.785))) * (z > 1.785), MARROW, 0.8)
    return p.put(sm(1.640, 1.628, z) * (~front), MARROW, 0.8).c


HEAD_ZS = np.array([1.625, 1.640, 1.654, 1.666, 1.678, 1.690, 1.703, 1.717, 1.730, 1.742, 1.756, 1.780, 1.804, 1.820, 1.828])
add('head', skull(HEAD_ROWS, relief, Z0, Z1), 26, (HEAD_ZS - Z0) / (Z1 - Z0), (420, 300), paint_head, HEAD, ao=0.30, bump=0.8)

# ---- the jaw: heavy, dropped a little, grinning


def jaw(u, v, fine):
    s = (u * 2 - 1) * 1.62
    c, sn = np.cos(s), np.sin(s)
    back = sm(0.95, 1.55, np.abs(s))
    top = 1.622 + 0.074 * back
    low = 1.566 + 0.022 * sm(0.2, 1.1, np.abs(s)) + 0.074 * sm(1.05, 1.62, np.abs(s))
    z = low + (top - low) * v
    r = np.interp(v, [0, 0.35, 0.7, 1.0], [0.92, 1.0, 0.96, 0.93])
    y = -0.012 - (0.092 + 0.010 * gauss(v - 0.18, 0.2) * gauss(s, 0.4)) * np.clip(c, -0.2, 1) * r
    d = 0.0
    if fine:
        q = np.abs((np.abs(s) * 0.083 / 0.0125) % 1 - 0.5)
        d = -0.003 * sm(0.36, 0.5, q) * sm(0.64, 0.72, v) * (np.abs(s) < 0.80)
    return xyz((0.081 * r + d) * sn, y - d * c, z)


def paint_jaw(u, v, P, N):
    s = (u * 2 - 1) * 1.62
    p = bone(P)
    row = (np.abs(s) < 0.80) & (v > 0.66)
    q = np.abs((np.abs(s) * 0.083 / 0.0125) % 1 - 0.5)
    p.put(gauss(v - 0.58, 0.07) * (np.abs(s) < 0.9), BONE_DARK, 0.6)
    p.put(row, 0xeadcae, 0.8).put(row * sm(0.38, 0.48, q), MARROW, 0.95)
    p.put(row & (np.floor(s * 0.083 / 0.0125) == 3), MARROW)
    p.put(sm(0.18, 0.0, v), BONE_DARK, 0.55)
    return p.put(gauss(np.abs(s) - 1.25, 0.16) * gauss(v - 0.45, 0.25), BONE_DARK, 0.35).c


add('jaw', jaw, 18, [0, 0.2, 0.5, 0.75, 1.0], (300, 90), paint_jaw, HEAD, closed=False, axis=lambda P: np.array([0, 0.0, 1.60]), ao=0.35)
add('gullet', tube([(0, -0.010, 1.585), (0, -0.030, 1.620), (0, -0.030, 1.655)], [(0.060, 0.050), (0.064, 0.056), (0.050, 0.050)], (0, 1, 0)), 10, 2, (30, 16),
    lambda u, v, P, N: Paint(u.shape, 0x160d0a).c, HEAD, ao=0)

# ---- the ferryman's coin in his left eye
COIN = np.array([SOCKET[0] + 0.002, -0.092, SOCKET[1] - 0.001])


def coin(u, v, fine):
    a = u * 2 * PI
    r = 0.0235 * np.interp(v, [0, 0.12, 0.9, 1.0], [1.0, 1.0, 0.05, 0.0])
    x, z = r * np.cos(a), r * np.sin(a)
    return xyz(COIN[0] + x, COIN[1] - 0.006 * (v > 0.05) + 0.45 * x, COIN[2] + z)


def paint_coin(u, v, P, N):
    x, z = P[..., 0] - COIN[0], P[..., 2] - COIN[2]
    r = np.hypot(x, z)
    p = Paint(u.shape, BRASS).mul(1 + 0.12 * noise(P, 120))
    p.put(gauss(x + 0.006 - z * 0.6, 0.007), BRASS_LIGHT, 0.6)
    p.put(np.abs(r - 0.0185) < 0.0013, BRASS_DARK, 0.85)
    boat = (np.abs(z + 0.005 - 12 * x ** 2) < 0.0022) & (np.abs(x) < 0.0125) | (np.abs(x) < 0.0011) & (z > -0.004) & (z < 0.012)
    return p.put(boat, BRASS_DARK, 0.95).put(r > 0.0215, BRASS_DARK, 0.6).c


add('coin', coin, 12, [0, 0.12, 1.0], (80, 40), paint_coin, HEAD, ao=0.1, axis=lambda P: COIN + (0, 0.03, 0))

result = M.finish()
