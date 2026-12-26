"""
Generates the Wraith Body: the Gibbeted, the ghost of a hanged man still in his cage. An empty hood with two teal eyes lolls inside a wide,
rusty gibbet; the noose is round his neck yet, broken manacles on his wrists, and his Team-coloured shroud falls to rags and wisps above
the ground: he has no feet.

    python art/build_wraith.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('wraith')  # nothing may rise above z 1.84
add = M.add
head_only = bc.rigid('head')

# ---- colours (sRGB)
GRAVE, GRAVE_DARK, GRAVE_LIGHT = 0x8b9ba3, 0x3f4c55, 0xc2cecd  # the burial cloth
MOULD, MOULD_DARK = 0x66734c, 0x37402c
IRON, IRON_DARK, RUST = 0x6b4c3b, 0x241812, 0xa5623a
STRAW, STRAW_DARK, STRAW_LIGHT = 0xbfa062, 0x54401f, 0xe9d59b
VOID, GLOW, TEAL = 0x070c0f, 0x1f7f7a, 0x5fead8
FLESH, FLESH_DARK, FLESH_LIGHT = 0x8c9ca3, 0x36424c, 0xacbabd
WOOD, WOOD_DARK = 0x8a6c49, 0x33241a
INSIDE = lambda P: P * np.array([0.0, 0.0, 1.0])


def cloth_weights(p):
    """All that hangs below the waist: passing from one leg to the other all the way across, so that the strips never part between them."""
    if p.z > 1.10:
        return bc.trunk_weights(p, neck=(1.585, 1.68))
    w = bc.drape_weights(p, shins=0.42)
    left = bc.smooth(-0.20, 0.20, p.x)
    for bone in ('thigh', 'shin'):
        both = w.get(bone + '_L', 0) + w.get(bone + '_R', 0)
        w[bone + '_L'], w[bone + '_R'] = both * left, both * (1 - left)
    return w


def hung(x, y, z, weights=cloth_weights):
    """For a stiff thing hung at that point: it goes with the cloth there, unbent."""
    w = weights(Vector((x, y, z)))
    return lambda p: w


# ================================================================ the body every layer lies on: none, only the way the cloth hangs
FORM = profile([  # z: half width, half depth, y of the middle (trailing behind him below)
    (0.03, 0.150, 0.130, 0.150), (0.20, 0.196, 0.165, 0.100), (0.40, 0.226, 0.190, 0.052), (0.60, 0.226, 0.188, 0.020), (0.80, 0.190, 0.154, 0.006), (0.98, 0.146, 0.114, 0.0),
    (1.10, 0.108, 0.084, 0.0), (1.20, 0.116, 0.088, 0.0), (1.34, 0.148, 0.102, 0.0), (1.45, 0.160, 0.100, 0.0), (1.54, 0.130, 0.080, 0.006), (1.61, 0.080, 0.070, 0.010)])


def folds(t, z):
    """The pleats that run down from the girdle, -1..1; the same for both layers, so that they lie in one another."""
    return np.cos(9 * t + 0.6 * np.sin(z * 5)) * sm(1.06, 0.72, z)


def form(t, z, off=0.0, y=0.0):
    rx, ry, y0 = FORM(z)
    d = off + 0.013 * folds(t, z)
    return ring(t, rx + d, ry + d, y0 + y, z)


class Strips:
    """A hem torn into strips: `rows` of (how high it is torn before it, how high its point ends, how far it leans, how far it curls out)."""

    def __init__(self, rows, phases=(0, 0.25, 0.5, 0.75), full=(0, 0.44, 1.0, 0.44)):
        n = len(rows)
        self.n = n
        self.tears = np.array([r[0] for r in rows] + [rows[0][0]])
        self.tips, self.lean, self.curl = (np.array([r[k] for r in rows]) for k in (1, 2, 3))
        self.us = np.array([(i + p) / n for i in range(n) for p in phases] + [1.0])
        hs = []
        for i in range(n):
            for p, f in zip(phases, full):
                torn = self.tears[i] + (self.tears[i + 1] - self.tears[i]) * p
                hs.append(torn + (self.tips[i] - torn) * f)
        self.hs = np.array(hs + [self.tears[-1]])

    def hem(self, u):
        return np.interp(u, self.us, self.hs)

    def at(self, u, z):
        """(which strip, -0.5..0.5 across it, 0..1 down it)"""
        q = np.clip(u * self.n, 0, self.n - 1e-6)
        i = np.floor(q).astype(int)
        torn = self.tears[i] + (self.tears[i + 1] - self.tears[i]) * (q - i)
        return i, q - i - 0.5, np.clip((torn - z) / (torn - self.tips[i]), 0, 1)


def rags(P, u, z, n, seed):
    """Threads running down torn cloth: about -1..1."""
    return 0.7 * noise2(u * n * 26 + 0.4 * np.sin(z * 30), z * 5, seed) + 0.5 * noise2(u * n * 60, z * 9, seed + 4)


def holes(P, seed, lots=0.0):
    """Moth holes, and the frayed rim round each: two 0..1 masks."""
    h = noise(P + seed, 21) + 0.35 * noise(P + seed, 75) + lots
    return sm(1.16, 1.24, h), sm(0.98, 1.10, h)


def team_cloth(p, P, z, seed, dirt_top=0.55):
    """What time did to the shroud: wear, water marks, mould and moth."""
    cloth(p, P, 0.07)
    p.put(sm(0.35, 1.2, fbm(P + seed, 10)), 0x83867b, 0.55).put(sm(0.45, 1.3, fbm(P + seed + 7, 8)), 0xffffff, 0.45)
    crease = noise(P * np.array([1, 1, 0.22]) + seed, 34) + 0.5 * noise(P * np.array([1, 1, 0.3]) + seed, 80)
    p.put(sm(0.45, 1.2, crease), TEAM_LIGHT, 0.35).put(sm(-0.45, -1.2, crease), TEAM_DARK, 0.42)
    mark = np.abs(noise(P * np.array([1, 1, 0.6]) + seed, 7) - 0.35)
    p.put(sm(0.05, 0.01, mark) * sm(-0.2, 0.5, noise(P + 3, 20)), 0x5f6058, 0.60)
    hole, rim = holes(P, seed)
    p.put(rim, 0xf4f4f4, 0.5).put(hole, 0x33363a, 0.9)
    return p


# ---------------------------------------------------------------- the grey burial cloth, seen down his front and in the tears
ROBE = Strips([(0.66, 0.26, 0.05, 0.0), (0.60, 0.17, -0.08, 0.02), (0.68, 0.36, 0.05, 0.0), (0.58, 0.12, 0.12, 0.02), (0.68, 0.30, -0.10, 0.01),
               (0.58, 0.16, -0.05, 0.02), (0.66, 0.34, 0.08, 0.0)])
RZ = [1.555, 1.45, 1.30, 1.12, 0.96, 0.78]


def down(v, tops, hem):
    """v 0..0.6 through the heights `tops`, then on to the hem."""
    k = np.linspace(0, 0.6, len(tops))
    return np.where(v < 0.6, np.interp(v, k, tops), tops[-1] + (v - 0.6) / 0.4 * (hem - tops[-1]))


def robe(u, v, fine):
    z = down(v, RZ, ROBE.hem(u))
    i, dx, q = ROBE.at(u, z)
    t = turn(u) + ROBE.lean[i] * q ** 2
    d = -0.015 - 0.018 * sm(1.02, 0.80, z) + ROBE.curl[i] * q ** 3
    if fine:
        d = d + 0.004 * noise2(t * 5, z * 9, 3) + 0.0035 * np.cos(z * 95 + 5 * np.sin(t)) * sm(1.06, 1.18, z)
    return form(t, z, d)


def paint_robe(u, v, P, N):
    z = P[..., 2]
    t = turn(u)
    i, dx, q = ROBE.at(u, z)
    p = Paint(u.shape, GRAVE)
    cloth(p, P, 0.10)
    p.put(sm(0.1, 1.1, fbm(P, 9)), GRAVE_LIGHT, 0.55).put(sm(0.3, 1.1, fbm(P + 5, 12)), GRAVE_DARK, 0.40)
    # Wound crosswise round his chest, as the dead are.
    for s, a, b in ((1, 0.115, 1.34), (-1, 0.13, 1.30)):
        w = (z - b - s * a * t) / 0.058
        f = w - np.floor(w)
        on = sm(1.10, 1.16, z)
        p.put(on * sm(0.10, 0.0, f), GRAVE_DARK, 0.75).put(on * gauss(f - 0.20, 0.07), GRAVE_LIGHT, 0.45)
    # An old seam down the front.
    x = t * 0.16 + 0.010 * np.sin(z * 17)
    low = sm(1.08, 1.04, z)
    p.put(low * gauss(x, 0.004), GRAVE_DARK, 0.9).put(low * (np.abs(x) < 0.020) * (np.abs((z * 24) % 1 - 0.5) < 0.12), 0x5e4b34, 0.9)
    p.mul(1 - 0.30 * sm(0.2, -1.0, folds(t, z)))
    m = noise(P + 2, 13) + 0.45 * noise(P, 50) + 0.5 * sm(0.75, 0.25, z)
    p.put(sm(0.42, 0.85, m), MOULD, 0.70).put(sm(0.80, 1.2, m), MOULD_DARK, 0.65)
    crease = noise(P * np.array([1, 1, 0.22]), 34) + 0.5 * noise(P * np.array([1, 1, 0.3]), 80)
    p.put(sm(0.4, 1.2, crease), GRAVE_LIGHT, 0.45).put(sm(-0.4, -1.2, crease), GRAVE_DARK, 0.5)
    p.put(sm(-0.1, -0.9, rags(P, u, z, 9, 2)) * sm(0, 0.4, q), GRAVE_DARK, 0.65).put(sm(0.1, 0.9, rags(P, u, z, 9, 2)) * sm(0, 0.4, q), GRAVE_LIGHT, 0.55)
    hole, rim = holes(P, 6, 0.10)
    return p.put(rim, GRAVE_LIGHT, 0.5).put(hole, 0x1d2429, 0.9).c


add('robe', robe, ROBE.us, [0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.86, 1.0], (320, 300), paint_robe, cloth_weights)

# ---------------------------------------------------------------- the dark inside: what is left of him, running out in a wisp


def core(u, v, fine):
    z = 0.92 - 0.80 * v
    rx, ry, y0 = FORM(z)
    k = np.interp(v, [0, 0.25, 0.55, 0.8, 1.0], [0.80, 0.72, 0.50, 0.24, 0.005])
    return ring(turn(u), rx * k, ry * k, y0 + 0.030 * v, z)


def paint_core(u, v, P, N):
    p = Paint(u.shape, 0x2b363e)
    s = noise2(u * 26 + 2 * np.sin(v * 6), v * 4, 3)
    return p.put(sm(0.0, 0.9, s), 0x55656c, 0.6).put(sm(0.0, -0.9, s), 0x141b20, 0.7).c


add('core', core, 9, [0, 0.25, 0.55, 0.8, 1.0], (110, 90), paint_core, cloth_weights, ao=0.4)

# ---------------------------------------------------------------- the shroud (Team colour): open down the front, the whole back, then torn to strips
SHROUD = Strips([(0.70, 0.13, 0.12, 0.03), (0.80, 0.045, -0.10, 0.06), (0.68, 0.24, 0.05, 0.02), (0.82, 0.04, -0.12, 0.08), (0.66, 0.20, 0.10, 0.02),
                 (0.78, 0.05, 0.10, 0.08), (0.66, 0.28, -0.10, 0.02), (0.82, 0.04, 0.12, 0.06), (0.72, 0.15, -0.10, 0.03)])
_gap = profile([(0.0, 0.62), (0.45, 0.60), (0.80, 0.46), (1.02, 0.24), (1.10, 0.20), (1.20, 0.34), (1.36, 0.62), (1.55, 0.55)])
GAP = lambda z: _gap(z)[0]
SZ = [1.56, 1.45, 1.30, 1.18, 1.09, 0.98, 0.88]


def shroud_t(u, z):
    return PI + (u - 0.5) * 2 * (PI - GAP(z)) + 0.05


def shroud(u, v, fine):
    z = down(v, SZ, SHROUD.hem(u))
    i, dx, q = SHROUD.at(u, z)
    t = shroud_t(u, z) + SHROUD.lean[i] * q ** 2
    edge = np.minimum(u, 1 - u)
    d = 0.004 + SHROUD.curl[i] * q ** 2.5 + 0.010 * sm(0.06, 0.0, edge) * sm(1.0, 0.8, z) + 0.010 * sm(1.18, 1.32, z) * sm(0.10, 0.0, edge)
    if fine:
        d = d + 0.0055 * noise2(t * 5, z * 3.2, 9) * sm(1.12, 0.95, z) + 0.004 * noise2(t * 5 + z * 4, z * 11, 12)
        d = d + 0.0035 * np.cos(26 * t + 2 * np.sin(4 * t)) * (gauss(z - 1.03, 0.06) + gauss(z - 1.17, 0.05))
    return form(t, z, d)


def edges(P, off, width, s, p):
    """The trim: a plaited cord sewn on along an edge, `off` metres from it."""
    b = (off - 0.007) / width
    p.put((b > -0.16) & (b < 1.16), TEAM_DARK, 0.95)
    return p.put((b > 0) & (b < 1) & knot(s, b), TEAM_LIGHT, 0.95)


def paint_shroud(u, v, P, N):
    z = P[..., 2]
    i, dx, q = SHROUD.at(u, z)
    t = shroud_t(u, z)
    p = Paint(u.shape, 0xe2e2e2)
    team_cloth(p, P, z, 4)
    p.mul(1 - 0.26 * sm(0.2, -1.0, folds(t, z)))
    p.mul(1 + 0.05 * np.sin(i * 5.1) * sm(0, 0.3, q))
    # Three long seams, and a patch sewn over a tear behind.
    for a in (PI, PI - 0.95, PI + 0.95):
        x = (t - a) * 0.16 + 0.006 * np.sin(z * 14 + a)
        on = sm(1.40, 1.36, z) * sm(0.30, 0.0, q)
        p.put(on * gauss(x, 0.0035), TEAM_DARK, 0.7).put(on * (np.abs(x - 0.010) < 0.0035) * ((z * 40) % 1 < 0.5), TEAM_LIGHT, 0.7)
    a, b = (t - PI - 0.52) * 0.18, z - 0.88
    a, b = a + 0.2 * b, b - 0.2 * a
    box = np.maximum(np.abs(a) / 0.055, np.abs(b) / 0.062)
    p.put(box < 1, 0xa8a8a8, 0.65).put((box > 0.97) & (box < 1.05), TEAM_DARK, 0.8)
    p.put((box > 0.82) & (box < 1.18) & (np.minimum((a * 60) % 1, (b * 60) % 1) < 0.28) & (np.abs(box - 1) < 0.15), TEAM_LIGHT, 0.6)
    s = rags(P, u, z, 10, 7)
    p.put(sm(-0.1, -0.9, s) * sm(0, 0.35, q), TEAM_DARK, 0.55).put(sm(0.1, 0.9, s) * sm(0, 0.35, q), TEAM_LIGHT, 0.6)
    off = np.minimum(u, 1 - u) * 2 * (PI - GAP(z)) * FORM(z)[0]
    side = sm(0.50, 0.62, z)
    b = (off - 0.007) / 0.026
    p.put((b > -0.16) * (b < 1.16) * side, TEAM_DARK, 0.95)
    p.put((b > 0) * (b < 1) * knot(z / 0.050, b) * side, TEAM_LIGHT, 0.95)
    # Mould and damp up from the tips, but these stay pale: he fades out below.
    p.put(sm(0.75, 0.10, z + 0.10 * noise(P, 9) + 0.05 * noise(P, 40)), 0x8b8d80, 0.45)
    return p.put(sm(0.88, 1.0, q), 0xf2f2f2, 0.35).c


SV = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.72, 0.86, 1.0]
add('shroud', shroud, SHROUD.us, SV, (600, 470), paint_shroud, cloth_weights, closed=False, team=True, axis=INSIDE)

# ---------------------------------------------------------------- loose strips and wisps between the layers


def wisp(name, t0, top, tip, width, team, off=-0.01, lean=0.0, wave=0.02, seed=0.0):
    """One long rag from `top` down to its point at `tip`, twisting as it goes."""
    def fn(u, v, fine):
        z = top + (tip - top) * v
        rx, ry, y0 = FORM(z)
        a = u * 2 - 1
        w = width * np.interp(v, [0, 0.25, 0.6, 0.85, 1.0], [0.8, 1.0, 0.72, 0.36, 0.01])
        t = t0 + lean * v ** 2 + wave / 0.2 * np.sin(v * 7 + seed) * v
        c, s = np.cos(t), np.sin(t)
        twist = 0.6 * np.sin(v * 5 + seed)
        d = off + 0.03 * v ** 2 + a * w * twist - 0.35 * w * np.abs(a)
        side = a * w * np.sqrt(1 - twist ** 2)
        return xyz((rx + d) * s + side * c, y0 - (ry + d) * c + side * s, z)

    def paint(u, v, P, N):
        s = 0.7 * noise2(u * 6 + 0.5 * np.sin(v * 9), v * 5, seed) + 0.6 * noise2(u * 15, v * 9, seed + 2)
        p = Paint(u.shape, 0xdedede if team else GRAVE)
        dark, light = (TEAM_DARK, TEAM_LIGHT) if team else (GRAVE_DARK, GRAVE_LIGHT)
        p.put(sm(0.0, -0.8, s), dark, 0.6).put(sm(0.05, 0.8, s), light, 0.7)
        p.put(sm(0.3, 0.0, v), dark, 0.5)
        if not team:
            p.put(sm(0.4, 1.0, noise(P, 24)), MOULD, 0.6)
        return p.c
    add(name, fn, 2, [0, 0.2, 0.42, 0.62, 0.82, 1.0], (36, 110), paint, cloth_weights, closed=False, team=team, axis=lambda P: INSIDE(P) + np.array([0, 0.05, 0]))


for i, (t0, top, tip, w, team, off, lean, seed) in enumerate((
        (-0.30, 0.80, 0.050, 0.034, False, -0.020, -0.20, 0.0), (0.55, 0.78, 0.030, 0.030, False, -0.022, 0.25, 2.0), (1.45, 0.76, 0.140, 0.032, False, -0.022, 0.15, 4.0),
        (-1.35, 0.74, 0.060, 0.030, False, -0.022, -0.20, 1.0), (2.35, 0.76, 0.110, 0.034, False, -0.020, 0.20, 3.0), (-2.45, 0.76, 0.035, 0.034, False, -0.020, -0.15, 5.0),
        (0.12, 0.72, 0.150, 0.026, True, -0.050, 0.10, 6.0), (PI, 0.72, 0.150, 0.030, True, -0.028, 0.10, 1.5))):
    wisp(f'wisp{i}', t0, top, tip, w, team, off, lean, seed=seed)

# ================================================================ rope: the girdle and the noose


def rope_paint(turns, coils=1.0):
    """Straw rope laid of three strands: `turns` counts them along it (u or v, whichever is the length)."""
    def paint(u, v, P, N):
        q = u * turns + v * coils
        f = q - np.floor(q)
        p = Paint(u.shape, STRAW)
        p.mul(1 + 0.12 * noise(P, 90) + 0.10 * noise(P, 300))
        p.put(sm(0.30, 0.0, np.minimum(f, 1 - f)), STRAW_DARK, 0.85).put(gauss(f - 0.55, 0.16), STRAW_LIGHT, 0.65)
        return p.put(sm(0.4, 1.2, noise(P, 30)), 0x7d6a45, 0.5).c
    return paint


def loop(centre, r, squash=1.0):
    """A closed rope: `centre(u)` its middle line, r its thickness. Returns it and its axis."""
    def fn(u, v, fine):
        c = centre(u)
        d = centre((u + 0.004) % 1) - centre((u - 0.004) % 1)
        d = d / np.linalg.norm(d, axis=-1, keepdims=True)
        up = np.array([0, 0, 1.0]) - d * d[..., 2:]
        up = up / np.linalg.norm(up, axis=-1, keepdims=True)
        out = np.cross(d, up)
        a = v * 2 * PI
        return c + up * (r * np.cos(a))[..., None] + out * (r * squash * np.sin(a))[..., None]
    U = np.linspace(0, 1, 721)[:-1]
    C = centre(U)

    def axis(P):
        d = np.linalg.norm(P[..., None, :] - C[None, None], axis=-1)
        return C[d.argmin(-1)]
    return fn, axis


def rope_end(name, path, r, weights, turns=9, size=(40, 90), segs=4):
    add(name, tube(path, [(r, r)] * len(path), (1, 0, 0)), 5, segs, size, lambda u, v, P, N: rope_paint(turns)(v, u, P, N), weights)


def fray(name, root, along, l, weights, spread=0.016, n=3):
    """The end of a cut rope: its strands sprung apart."""
    root, along = np.array(root, float), np.array(along, float)
    for i in range(n):
        a = 2 * PI * i / n + 0.4
        o = np.array([math.cos(a), math.sin(a), 0]) * spread
        M.lock(f'{name}{i}', [root, root + along * l * 0.5 + o * 0.7, root + along * l + o * (1.6 + 0.4 * i)], [(0.008, 0.008), (0.009, 0.007), (0.001, 0.001)], (1, 0.2, 0),
               (STRAW, STRAW_DARK, STRAW_LIGHT), sides=4, segs=2, size=(22, 44), weights=weights, mirror=False, seed=i)


for i, (z0, sl) in enumerate(((1.112, 0.012), (1.078, -0.010))):
    c = lambda u, z0=z0, sl=sl: form(turn(u), z0 + sl * np.sin(turn(u) + 0.6), 0.019)
    fn, ax = loop(c, 0.0165)
    add(f'girdle{i}', fn, 16, 4, (300, 28), rope_paint(44), cloth_weights, axis=ax)
GX = np.array(form(np.array(-0.45), np.array(1.09), 0.036))
GW = hung(*GX)
add('girdle_knot', tube([GX + q for q in ([0.020, 0.006, 0.028], [0.004, -0.010, 0.006], [-0.014, -0.004, -0.034])], [(0.012, 0.012), (0.026, 0.022), (0.012, 0.012)], (1, 0, 0)), 6, 3, (40, 40),
    lambda u, v, P, N: rope_paint(4)(v, u, P, N), GW)
rope_end('girdle_end', [GX + q for q in ([-0.008, -0.004, -0.02], [-0.018, -0.030, -0.13], [-0.012, -0.042, -0.25])], 0.0115, GW, 12)
fray('girdle_fray', GX + np.array([-0.012, -0.042, -0.245]), (0, 0, -1), 0.070, GW)

# ================================================================ the mantle (Team colour): the shroud drawn over his sloping shoulders
_half = [  # neck, shoulder, the tips, from the front round his left side to the back
    [(0, -0.085, 1.560), (0.045, -0.082, 1.566), (0.080, -0.062, 1.585), (0.098, -0.030, 1.603), (0.104, 0.008, 1.612), (0.094, 0.050, 1.615), (0.070, 0.082, 1.616), (0.038, 0.100, 1.616), (0, 0.106, 1.616)],
    [(0, -0.130, 1.485), (0.066, -0.128, 1.494), (0.125, -0.112, 1.520), (0.185, -0.082, 1.552), (0.215, 0.000, 1.580), (0.180, 0.085, 1.553), (0.125, 0.122, 1.535), (0.066, 0.138, 1.520), (0, 0.142, 1.515)],
    [(0, -0.142, 1.400), (0.085, -0.146, 1.400), (0.170, -0.138, 1.418), (0.265, -0.098, 1.485), (0.350, 0.000, 1.585), (0.262, 0.104, 1.470), (0.165, 0.152, 1.370), (0.082, 0.168, 1.320), (0, 0.172, 1.300)]]
_mantle = patch([[(-x, y, z) for x, y, z in r[::-1]] + r[1:] for r in _half], round_=True)
MIDDLE = np.array([0, 0, 1.38])


def mantle_at(u, s, off=0.0):
    P = _mantle(u, s, False)
    e = 0.01
    n = np.cross(_mantle((u + e) % 1, s, False) - _mantle((u - e) % 1, s, False), _mantle(u, np.clip(s + e, 0, 1.2), False) - _mantle(u, np.clip(s - e, 0, 1.2), False))
    n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
    n = n * np.where((n * (P - MIDDLE)).sum(-1, keepdims=True) < 0, -1, 1)
    return P + n * np.asarray(off)[..., None]


def cover_weights(p):
    return bc.blend(bc.trunk_weights(p, neck=(1.60, 1.70)), {f"upperArm_{'L' if p.x > 0 else 'R'}": 1}, bc.smooth(0.11, 0.215, abs(p.x)) * 0.90)


MT = np.array([1.12, 0.86, 1.02, 0.90, 1.14, 0.88, 1.00, 0.84, 1.06, 0.92, 1.16, 0.86])
MANTLE_N = len(MT)
MANTLE_US = np.array([(i + p) / MANTLE_N for i in range(MANTLE_N) for p in (0, 0.3, 0.5, 0.7)] + [1.0])
MANTLE_HEM = lambda u: np.interp(u, MANTLE_US, np.array([x for t in MT for x in (0.74, 0.74 + 0.42 * (t - 0.74), t, 0.74 + 0.48 * (t - 0.74))] + [0.74]))


def mantle(u, v, fine):
    s = v * MANTLE_HEM(u)
    w = 2 * PI * u * MANTLE_N
    d = 0.010 + 0.007 * sm(0.45, 1.0, s) * -np.cos(w) + 0.010 * v ** 4
    if fine:
        d = d + 0.004 * noise2(u * 16, s * 3, 4) + 0.003 * np.cos(s * 26 + 4 * np.sin(u * 14)) * sm(0.1, 0.3, s) * sm(0.85, 0.6, s)
    return mantle_at(u, s, d)


def paint_mantle(u, v, P, N):
    s = v * MANTLE_HEM(u)
    p = Paint(u.shape, 0xe2e2e2)
    team_cloth(p, P, P[..., 2], 11)
    b = (s - 0.555) / 0.125
    p.put((b > -0.14) & (b < 1.14), TEAM_DARK, 0.95)
    p.put((b > 0) & (b < 1) & knot(u * 30, b), TEAM_LIGHT, 0.95)
    r = rags(P, u, s, 12, 5)
    low = sm(0.72, 0.80, s)
    p.put(low * sm(0.0, -0.9, r), TEAM_DARK, 0.55).put(low * sm(0.1, 0.9, r), TEAM_LIGHT, 0.55)
    return p.put(sm(0.965, 0.985, v), TEAM_LIGHT, 0.6).put(sm(0.10, 0.0, s), TEAM_DARK, 0.5).c


add('mantle', mantle, MANTLE_US, [0, 0.25, 0.5, 0.75, 1.0], (520, 130), paint_mantle, cover_weights, team=True, axis=lambda P: MIDDLE)

# ---------------------------------------------------------------- the noose, its hangman's knot under his left ear, slipped to the front


def noose_line(u):
    t = turn(u)
    s = 0.26 + 0.18 * sm(-0.2, 1.0, np.cos(t - 0.25)) + 0.10 * np.sin(t) ** 2
    return mantle_at(u, s, 0.026)


NECK = lambda p: bc.trunk_weights(p, neck=(1.60, 1.70))
fn, ax = loop(noose_line, 0.0165)
add('noose', fn, 20, 5, (360, 34), rope_paint(38), NECK, axis=ax)
KN = np.array(noose_line(np.array(0.5 + 0.30 / (2 * PI))))
CHEST = bc.rigid('spine')


def coils(u, v, fine):
    P = tube([KN + q for q in ([-0.004, 0.004, 0.026], [0.004, -0.010, -0.010], [0.012, -0.018, -0.060], [0.016, -0.018, -0.112], [0.016, -0.014, -0.122])],
             [(0.010, 0.010), (0.024, 0.021), (0.025, 0.022), (0.021, 0.019), (0.006, 0.006)], (0, -1, 0))(u, v, fine)
    return P


def paint_coils(u, v, P, N):
    q = v * 8.5 + 0.10 * np.sin(u * 2 * PI)
    f = q - np.floor(q)
    p = Paint(u.shape, STRAW)
    lay = (u * 14 + q * 0.5) % 1
    p.put(sm(0.25, 0.0, np.minimum(lay, 1 - lay)), STRAW_DARK, 0.45)
    p.put(sm(0.24, 0.04, np.minimum(f, 1 - f)), 0x33250f, 0.95).put(gauss(f - 0.42, 0.15), STRAW_LIGHT, 0.6)
    return p.mul(1 + 0.12 * noise(P, 120)).c


add('coils', coils, 8, [0, 0.16, 0.38, 0.62, 0.86, 1.0], (90, 130), paint_coils, CHEST, axis=lambda P: KN + np.array([0.008, -0.01, 0]) + (P - KN) * np.array([0, 0, 1.0]))
END = KN + np.array([0.016, -0.015, -0.115])
rope_end('noose_end', [END, END + np.array([0.012, 0.008, -0.075]), END + np.array([0.004, 0.014, -0.150])], 0.0125, CHEST, 9)
fray('noose_fray', END + np.array([0.004, 0.014, -0.145]), (0, 0, -1), 0.085, CHEST, 0.018)

# ---------------------------------------------------------------- the condemned man's board, wordless, on a string
BC, BT = np.array([-0.045, -0.142, 1.262]), 0.16  # its middle, and how far it hangs askew


def swung(x, y, z):
    return BC + xyz(x * math.cos(BT) - z * math.sin(BT), y, x * math.sin(BT) + z * math.cos(BT))


BOARD_U = np.array([0, 0.11, 0.25, 0.39, 0.5, 0.61, 0.75, 0.89, 1.0])


def board(u, v, fine):
    """A split plank: v from its back edge round to the middle of its front."""
    x = np.interp(u, BOARD_U, [1, 1.0, 0.05, -1, -0.96, -1, -0.1, 1, 1])
    z = np.interp(u, BOARD_U, [0.05, 0.90, 1, 0.94, 0.0, -1, -0.93, -1, 0.05])
    k, y = np.interp(v, [0, 0.3, 0.42, 1], [1, 1, 0.92, 0.001]), np.interp(v, [0, 0.3, 0.42, 1], [0.012, -0.007, -0.013, -0.013])
    return swung(0.088 * k * x, y, 0.054 * k * z)


def paint_board(u, v, P, N):
    d = P - BC
    x, z = d[..., 0] * math.cos(BT) + d[..., 2] * math.sin(BT), d[..., 2] * math.cos(BT) - d[..., 0] * math.sin(BT)
    p = Paint(u.shape, WOOD)
    g = noise2(z * 190 + 2.5 * np.sin(x * 22), x * 9, 3) + 0.5 * noise2(z * 420, x * 16, 5)
    p.put(sm(0.0, -1.0, g), WOOD_DARK, 0.6).put(sm(0.1, 1.0, g), 0xc4a375, 0.6)
    p.put(sm(0.05, 0.0, np.abs(z - 0.004 - 0.06 * x) - 0.0006) * 0 + gauss(z - 0.006 - 0.07 * x - 0.003 * np.sin(x * 60), 0.0016), 0x140d08, 0.95)
    # The gallows burnt into it with a hot iron, half worn away.
    a = lambda x0, z0, x1, z1: np.hypot(x - x0 - np.clip(((x - x0) * (x1 - x0) + (z - z0) * (z1 - z0)) / ((x1 - x0) ** 2 + (z1 - z0) ** 2), 0, 1) * (x1 - x0),
                                        z - z0 - np.clip(((x - x0) * (x1 - x0) + (z - z0) * (z1 - z0)) / ((x1 - x0) ** 2 + (z1 - z0) ** 2), 0, 1) * (z1 - z0))
    burn = np.minimum.reduce([a(-0.030, -0.034, -0.030, 0.034), a(-0.030, 0.034, 0.020, 0.034), a(-0.046, -0.034, 0.026, -0.034), a(-0.030, 0.016, -0.014, 0.034), a(0.016, 0.034, 0.016, 0.016),
                              np.abs(np.hypot(x - 0.016, (z - 0.006) * 0.85) - 0.008)])
    p.put(sm(0.0040, 0.0020, burn), 0x1c110a, 0.88)
    for sx in (-1, 1):
        p.put(np.hypot(x - sx * 0.068, z - 0.036) < 0.0065, 0x120c08).put(np.hypot(x - sx * 0.068, z + 0.036) < 0.0045, RUST)
    p.put(sm(0.45, 0.30, v), WOOD_DARK, 0.6)
    return p.put(sm(0.5, 1.1, noise(P, 34)), MOULD, 0.6).c


add('board', board, BOARD_U, [0, 0.3, 0.42, 1.0], (150, 110), paint_board, CHEST, axis=lambda P: BC + np.array([0, 0.03, 0]))
for i, (x, u1, s1) in enumerate(((-0.068, 0.405, 0.30), (0.068, 0.575, 0.34))):
    a, c = swung(np.array(x), np.array(-0.014), np.array(0.036)), mantle_at(np.array(u1), np.array(s1), 0.016)
    m = mantle_at(np.array(0.5 + (u1 - 0.5) * 0.8), np.array(0.95), 0.034)
    add(f'string{i}', tube([a, m, c], [(0.0050, 0.0050)] * 3, (1, 0, 0)), 4, 3, (16, 70), lambda u, v, P, N: rope_paint(14)(v, u, P, N), CHEST)

# ================================================================ sleeves (Team colour): wide bells, torn to long tatters
SL = profile([  # x along the arm: half depth, up, down
    (0.10, 0.040, 0.024, 0.045), (0.22, 0.056, 0.048, 0.060), (0.36, 0.062, 0.052, 0.078), (0.48, 0.072, 0.054, 0.135), (0.62, 0.088, 0.058, 0.215), (0.78, 0.092, 0.058, 0.250)])
SLT = [(0.05, 0.02), (0.10, 0.0), (0.03, 0.06), (0.09, 0.17), (0.02, 0.08), (0.11, 0.0), (0.03, 0.02)]  # each tatter: how far along the arm, how far down
SLN = len(SLT)
SL_US = np.array([(i + p) / SLN for i in range(SLN) for p in (0, 0.5)] + [1.0])
SL_X = lambda u: np.interp(u, SL_US, [x for a, _ in SLT for x in (0.0, a)] + [0.0])
SL_Z = lambda u: np.interp(u, SL_US, [x for _, b in SLT for x in (0.0, b)] + [0.0])
SL_V = [0, 0.14, 0.28, 0.42, 0.56, 0.72, 0.86, 1.0]


def sleeve(u, v, fine):
    out = np.minimum(v / 0.72, 1.0)
    back = np.clip((v - 0.72) / 0.28, 0, 1)
    reach = 0.10 + 0.46 * out
    end = sm(0.72, 1.0, out) * (1 - 0.95 * sm(0.0, 0.5, back))
    x = reach + SL_X(u) * end - 0.20 * back
    d, up, dn = SL(reach + 0.03 * end - 0.20 * back)
    a = (u - 0.5) * 2 * PI + PI  # the seam below... the middle of u on top
    c, s = np.cos(a), np.sin(a)
    k = 1 - 0.16 * sm(0.0, 0.5, back)
    w = 0.006 * np.cos(5 * a + 3 * x) * out * (1 - back)
    if fine:
        w = w + (0.004 * noise2(x * 24 + 2 * np.sin(a), 3 * np.cos(a), 7) + 0.0035 * np.cos(x * 62 + 1.5 * np.sin(a)) * sm(0.14, 0.24, x) * sm(0.58, 0.50, x)) * (back == 0)
    return xyz(x, (d + w) * k * s, 1.522 - np.where(c > 0, dn, up) * k * c - w * c - SL_Z(u) * end)


def paint_sleeve(u, v, P, N):
    out, back = np.minimum(v / 0.72, 1.0), v > 0.725
    p = Paint(u.shape, 0xe0e0e0)
    team_cloth(p, P, P[..., 2], 17)
    a = u * 2 * PI
    p.mul(1 - 0.20 * sm(0.0, -1.0, np.cos(5 * (a - PI) + PI * 5 + 3 * P[..., 0])))
    b = (out - 0.70) / 0.085
    p.put((b > -0.14) & (b < 1.14), TEAM_DARK, 0.95).put((b > 0) & (b < 1) & knot(u * 15, b), TEAM_LIGHT, 0.95)
    r = 0.7 * noise2(u * 60, v * 5, 2) + 0.5 * noise2(u * 130, v * 9, 6)
    low = sm(0.82, 0.90, out)
    p.put(low * sm(0.0, -0.9, r), TEAM_DARK, 0.5).put(low * sm(0.1, 0.9, r), TEAM_LIGHT, 0.6)
    return p.put(back, 0x3a3d40, 0.85).put((v > 0.700) & (v < 0.728), TEAM_LIGHT, 0.6).c


add('sleeve', sleeve, SL_US, SL_V, (300, 230), paint_sleeve, arm_weights, mirror=True, team=True, axis=lambda P: P * np.array([1, 0, 0]) + np.array([0, 0, 1.49]))

# ---------------------------------------------------------------- arms and hands: skin and bone, cold grey-blue


def flesh(p, P):
    p.mul(1 + 0.07 * noise(P, 60) + 0.05 * noise(P, 220))
    return p.put(sm(0.3, 1.2, noise(P, 26)), 0x6f7a92, 0.45).put(sm(0.5, 1.2, noise(P + 4, 34)), 0x7d8a72, 0.4)


def forearm_d(u, v, P, fine):
    a = u * 2 * PI
    return 0.0032 * np.cos(a * 4 + 1.5) * sm(0.15, 0.4, v) * (1.0 if fine else 0.6)


def paint_forearm(u, v, P, N):
    p = flesh(Paint(u.shape, FLESH), P)
    s = np.cos(u * 2 * PI * 4 + 1.5)
    p.put(sm(-0.1, -1.0, s), FLESH_DARK, 0.65).put(sm(0.3, 1.0, s), FLESH_LIGHT, 0.5)
    return p.put(sm(0.4, 0.0, v), VOID, 0.6).c


add('forearm', displaced(tube([(0.42, 0, 1.515), (0.52, 0, 1.515), (0.62, 0, 1.522), (0.71, 0, 1.522), (0.780, 0, 1.524)], [(0.022, 0.022), (0.030, 0.030), (0.029, 0.027), (0.021, 0.019), (0.024, 0.018)], (0, 0, 1)), forearm_d),
    8, 5, (90, 120), paint_forearm, lambda p: wrist_weights(p) if p.x > 0.6 else arm_weights(p), mirror=True)


def paint_hand(u, v, P, N):
    p = flesh(Paint(u.shape, FLESH), P)
    ang = np.arctan2(P[..., 2] - GRIP[1], P[..., 0] - GRIP[0])
    far = np.hypot(P[..., 0] - GRIP[0], P[..., 2] - GRIP[1]) > 0.02
    # Knuckles pale over the bone, dark between; the tendons of the back of the hand; black nails.
    for k in (1.25, 0.15, -1.15):
        p.put(gauss(ang - k, 0.16) * far, FLESH_LIGHT, 0.75)
    for k in (0.70, -0.55):
        p.put(gauss(ang - k, 0.13) * far, FLESH_DARK, 0.45)
    top = sm(0.4, 0.9, N[..., 2]) * (P[..., 0] < 0.815)
    p.put(top * sm(0.2, -0.9, np.cos(P[..., 1] * 330)), FLESH_DARK, 0.55)
    return p.put(sm(-1.85, -2.05, ang) * (v > 0.80), 0x23282b, 0.85).c


M.hands(paint_hand, size=1.10, fingers=[(-0.030, 0.0084, 1.06), (-0.0105, 0.0088, 1.16), (0.0095, 0.0084, 1.10), (0.028, 0.0076, 1.00)], segs=5)

# ---------------------------------------------------------------- iron


def rusty(u, v, P, N, base=IRON, amount=0.42):
    p = metal(Paint(u.shape, base), P, N, 0.75, amount)
    p.put(sm(0.35, 1.0, noise(P + 6, 38) + 0.4 * noise(P, 130)), IRON_DARK, 0.55)
    return p.put(noise(P + 1, 95) > 0.95, 0xc98a52, 0.55)


def manacle(u, v, fine):
    a, w = u * 2 * PI, v * 2 * PI
    x = 0.712 + 0.021 * np.sign(np.cos(w)) * np.abs(np.cos(w)) ** 0.6
    r = 0.040 + 0.0085 * np.sin(w)
    r = r + 0.010 * gauss(np.abs((u - 0.75)), 0.05) * (np.sin(w) > 0)
    return xyz(x, r * np.cos(a), 1.522 + r * np.sin(a) - 0.004)


def paint_manacle(u, v, P, N):
    p = rusty(u, v, P, N, 0x75553f)
    p.put(gauss(np.abs(np.abs(P[..., 0] - 0.712) - 0.013), 0.002), IRON_DARK, 0.8)
    q = (u * 6) % 1 - 0.5
    return p.put(np.hypot(q * 0.045, P[..., 0] - 0.712) < 0.0052, 0xc49468, 0.8).c


FORE = bc.rigid('forearm_L')
add('manacle', manacle, 9, [0, 0.25, 0.5, 0.75, 1.0], (110, 60), paint_manacle, FORE, mirror=True, axis=lambda P: (lambda a: xyz(0.712 + 0 * a, 0.040 * np.cos(a), 1.518 + 0.040 * np.sin(a)))(np.arctan2(P[..., 2] - 1.518, P[..., 1])))


def link(name, middle, along, across, weights, long=0.040, wide=0.024, r=0.0085, opened=0.0, tilt=lambda P: P, sides=7, **k):
    """One link of a chain; `opened` leaves a gap in it, where it broke."""
    middle, along, across = (np.array(q, float) for q in (middle, along, across))
    along = along / np.linalg.norm(along)
    across = across - along * (across @ along)
    across = across / np.linalg.norm(across)
    up = np.cross(along, across)

    def line(a):
        return middle + along * (long * np.cos(a))[..., None] + across * (wide * np.sin(a))[..., None]

    def fn(u, v, fine):
        g = opened + u * (2 * PI - 2 * opened) if opened else u * 2 * PI
        b = v * 2 * PI
        k = 1 + 0 * u if not opened else np.interp(u, [0, 0.03, 0.97, 1.0], [0.2, 1, 1, 0.2])
        rad = r * k * np.cos(b)
        return tilt(line(g) + along * (rad * np.cos(g))[..., None] + across * (rad * np.sin(g))[..., None] + up * (r * k * np.sin(b))[..., None])

    def axis(P):
        a = np.linspace(0, 2 * PI, 91)
        C = tilt(line(a))
        return C[np.linalg.norm(P[..., None, :] - C, axis=-1).argmin(-1)]
    add(name, fn, sides, 3, (46, 20), lambda u, v, P, N: rusty(u, v, P, N, 0x7a5a45).c, weights, axis=axis, ao=0.5, **k)


link('shackle0', (0.712, 0.0, 1.442), (0, 0, -1), (0, 1, 0), FORE, 0.030, 0.018, 0.0068, mirror=True)
link('shackle1', (0.712, 0.004, 1.392), (0.05, 0.1, -1), (1, 0, 0), FORE, 0.030, 0.018, 0.0068, mirror=True)
link('shackle2', (0.716, 0.008, 1.342), (0.1, 0.1, -1), (0, 1, 0.1), FORE, 0.030, 0.018, 0.0068, opened=0.45, mirror=True)

# ================================================================ the head: a hood with nobody in it, hanging to one side as from a broken neck
LOLL = 0.17


def loll(P):
    x, z = P[..., 0], P[..., 2] - 1.60
    k = LOLL * sm(-0.02, 0.10, z)
    return xyz(x * np.cos(k) + z * np.sin(k) - 0.012, P[..., 1], 1.60 + z * np.cos(k) - x * np.sin(k))


both = lambda half: [(-x, y, z) for x, y, z in half[:0:-1]] + list(half)
_hood = patch([  # each from the top over his left side down to the collar: the lining, the rim, the crown, the back, the tail
    both([(0, 0.000, 1.770), (0.040, 0.004, 1.760), (0.060, 0.010, 1.710), (0.048, 0.010, 1.635), (0.030, 0.010, 1.570)]),
    both([(0, -0.180, 1.768), (0.036, -0.142, 1.752), (0.083, -0.098, 1.700), (0.086, -0.088, 1.625), (0.060, -0.094, 1.556)]),
    both([(0, -0.105, 1.802), (0.050, -0.084, 1.782), (0.102, -0.050, 1.708), (0.104, -0.044, 1.628), (0.086, -0.052, 1.556)]),
    both([(0, 0.010, 1.800), (0.060, 0.018, 1.776), (0.106, 0.026, 1.702), (0.108, 0.028, 1.628), (0.092, 0.018, 1.556)]),
    both([(0, 0.105, 1.770), (0.050, 0.102, 1.748), (0.086, 0.096, 1.688), (0.090, 0.088, 1.625), (0.084, 0.070, 1.556)]),
    both([(0, 0.178, 1.700), (0.024, 0.172, 1.688), (0.040, 0.160, 1.655), (0.050, 0.138, 1.612), (0.056, 0.100, 1.560)]),
    both([(0, 0.200, 1.592), (0.004, 0.196, 1.586), (0.007, 0.190, 1.578), (0.006, 0.182, 1.570), (0, 0.172, 1.562)])])


def hood(u, v, fine):
    P = _hood(u, v, fine)
    if fine:
        out = P - np.array([0, 0.02, 1.68])
        out = out / np.linalg.norm(out, axis=-1, keepdims=True)
        d = 0.004 * noise2(u * 9, v * 8, 4) + 0.0040 * np.cos(v * 30 + 4 * np.sin(u * 8)) * sm(0.30, 0.50, v) * sm(0.02, 0.25, np.minimum(u, 1 - u))
        d = d - 0.004 * gauss(u - 0.5, 0.010) * (v > 0.3)
        P = P + out * d[..., None]
    return loll(P)


EYE = (0.034, 1.690, -0.072)


def eyelight(P, r):
    """How near the light of his eyes a point lies, 0..1."""
    e = np.zeros(P.shape[:-1])
    for s in (-1, 1):
        c = loll(np.array([s * EYE[0], EYE[2], EYE[1]]))
        e = np.maximum(e, gauss(np.linalg.norm(P - c, axis=-1), r))
    return e


def paint_hood(u, v, P, N):
    p = Paint(u.shape, 0xe0e0e0)
    team_cloth(p, P, P[..., 2], 23)
    p.put((np.abs(u - 0.5) < 0.006) & (v > 0.3), TEAM_DARK, 0.8).put((np.abs(np.abs(u - 0.5) - 0.013) < 0.0035) & (v > 0.3) & ((v * 34) % 1 < 0.5), TEAM_LIGHT, 0.7)
    b = (v - 0.185) / 0.085
    p.put((v > 0.165) & (v < 0.285), TEAM_DARK, 0.95)
    p.put((b > 0) & (b < 1) & knot(u * 17, b), TEAM_LIGHT, 0.95)
    p.put(sm(0.90, 1.0, v), 0x9a9a92, 0.5)
    inner = sm(0.168, 0.150, v)
    p.put(inner, 0x060809)
    # The Team colour multiplies this piece, so only a pale breath of light shows on the lining.
    return p.put(inner * eyelight(P, 0.050), 0x4d6a68, 0.55).c


HOOD_V = [0, 0.10, 0.167, 0.24, 0.333, 0.45, 0.58, 0.70, 0.84, 1.0]
add('hood', hood, 16, HOOD_V, (400, 250), paint_hood, head_only, closed=False, team=True, axis=lambda P: np.array([0, 0.03, 1.66]), ao=0.45)


def dark(u, v, fine):
    """What is in the hood: a darkness, a little like a face."""
    a, z = (u * 2 - 1), 1.572 + v * 0.196
    w = np.interp(v, [0, 0.25, 0.65, 0.85, 1], [0.050, 0.080, 0.092, 0.076, 0.026])
    return loll(xyz(a * w, -0.042 - 0.030 * (1 - a ** 2) ** 0.8 * np.interp(v, [0, 0.4, 0.7, 1], [0.6, 1, 0.95, 0.4]) + 0.030 * np.abs(a) ** 3, z))


def paint_dark(u, v, P, N):
    v = np.asarray(v)
    z = 1.572 + v * 0.196
    x = (u * 2 - 1) * np.interp(v, [0, 0.25, 0.65, 0.85, 1], [0.050, 0.080, 0.092, 0.076, 0.026])
    dx = np.abs(x) - EYE[0]
    p = Paint(u.shape, VOID)
    # Mournful: the outer corners droop. The light runs down below each eye like tears.
    d = z - EYE[1] + 0.28 * dx + 5.0 * dx ** 2
    p.put(gauss(dx, 0.030) * gauss(d, 0.026), GLOW, 0.75)
    run = gauss(dx - 0.002 - 0.003 * np.sin(z * 90), 0.0052) * sm(EYE[1], EYE[1] - 0.008, z) * sm(EYE[1] - 0.085, EYE[1] - 0.015, z)
    p.put(run, GLOW, 0.95)
    p.put(np.clip(1.7 * gauss(dx, 0.0165) * gauss(d, 0.0092), 0, 1), TEAL)
    p.put(np.clip(1.5 * gauss(dx, 0.0095) * gauss(d, 0.0046), 0, 1), 0xe9fff8)
    # The faintest hollow of a cheek and a mouth, or so it seems.
    p.put(gauss(np.abs(x) - 0.030, 0.016) * gauss(z - 1.655, 0.016), 0x12343a, 0.45)
    return p.c


add('dark', dark, 8, [0, 0.2, 0.42, 0.64, 0.84, 1.0], (180, 200), paint_dark, head_only, closed=False, axis=lambda P: np.array([0, 0.3, 1.66]), ao=0, bump=0)

# ================================================================ the gibbet: seven bars, two hoops, a ring and what is left of its chain
CY = 0.010
CAGE = profile([(0, 0.046, 1.808), (0.22, 0.150, 1.797), (0.42, 0.246, 1.757), (0.60, 0.300, 1.690), (0.74, 0.305, 1.640), (0.87, 0.282, 1.590), (0.95, 0.292, 1.554), (1.0, 0.322, 1.532)])  # a bar's radius and height
HOOP_LOW, HOOP_HIGH = 0.87, 0.33


def cage(P):
    """The whole of it sits askew: lower in front, and down a little on his right."""
    x, y, z = P[..., 0], P[..., 1] - CY, P[..., 2]
    return xyz(x, P[..., 1], z + (0.075 * y + 0.045 * x) * sm(1.80, 1.70, z))


SQUARE_U = [0, 0.25, 0.5, 0.75, 1.0]
SQ = lambda u: (np.interp(u, SQUARE_U, [1, -1, -1, 1, 1]), np.interp(u, SQUARE_U, [1, 1, -1, -1, 1]))


def bar(angle, v0=0.0, v1=1.0, bend=0.0, snapped=0):
    """A flat iron bar down the cage from `v0` to `v1`; `bend` throws its broken end out."""
    def fn(u, v, fine):
        a, b = SQ(u)
        s = v0 + v * (v1 - v0)
        r, z = CAGE(s)
        e = 0.01
        r1, z1 = CAGE(np.clip(s + e, 0, 1))
        r0, z0 = CAGE(np.clip(s - e, 0, 1))
        l = np.hypot(r1 - r0, z1 - z0)
        nr, nz = -(z1 - z0) / l, (r1 - r0) / l
        far = v if snapped > 0 else 1 - v
        r = r + bend * sm(0.45, 1.0, far) ** 1.5
        w = 0.0165 * (1 + 0.28 * gauss(s - HOOP_LOW, 0.045) + 0.28 * gauss(s - HOOP_HIGH, 0.05)) * np.interp(s, [0.92, 1.0], [1.0, 0.12])
        h = 0.0065 * np.interp(s, [0.95, 1.0], [1.0, 0.4])
        if snapped:
            w, h = w * np.interp(far, [0.80, 1.0], [1.0, 0.18]), h * np.interp(far, [0.80, 1.0], [1.0, 0.10])
        r, z = r + b * h * nr, z + b * h * nz
        side = a * w
        return cage(xyz(r * math.sin(angle) + side * math.cos(angle), CY - r * math.cos(angle) + side * math.sin(angle), z))
    return fn


def paint_iron(u, v, P, N):
    p = rusty(u, v, P, N, amount=0.50)
    p.put(sm(0.1, 0.8, noise(P + 9, 24)), RUST, 0.50).put(gauss(v - 0.87, 0.06) + gauss(v - 0.33, 0.05), IRON_DARK, 0.35)
    f = (u * 4) % 1
    p.put(sm(0.14, 0.0, np.minimum(f, 1 - f)), 0xb98256, 0.40)
    return p.c


BAR_V = [0, 0.22, 0.42, 0.60, 0.74, 0.87, 0.95, 1.0]
for nm, deg, mir in (('r', -36, False), ('side', 90, True), ('behind', 144, True), ('back', 180, False)):
    add(f'bar_{nm}', bar(math.radians(deg)), SQUARE_U, BAR_V, (60, 170), paint_iron, head_only, mirror=mir, ao=0.4)
add('bar_stub', bar(math.radians(36), 0, 0.50, 0.060, 1), SQUARE_U, [0, 0.3, 0.6, 0.86, 1.0], (60, 100), paint_iron, head_only, ao=0.4)
add('bar_stump', bar(math.radians(36), 0.76, 1.0, 0.030, -1), SQUARE_U, [0, 0.25, 0.5, 0.8, 1.0], (60, 60), paint_iron, head_only, ao=0.4)


def hoop(s, high, thick, out=0.0):
    r0, z0 = (float(x) for x in CAGE(np.array(s)))
    r0 += out

    def fn(u, v, fine):
        a, b = SQ(v)
        t = turn(u)
        r = r0 + a * thick + 0.004 * np.sin(2 * t + 1)
        return cage(ring(t, r, r, CY, z0 + b * high))
    return fn, lambda P: cage(ring(np.arctan2(P[..., 0], CY - P[..., 1]), r0, r0, CY, z0))


def paint_hoop(u, v, P, N):
    p = rusty(u, v, P, N, 0x7b5742, 0.50)
    p.put(sm(0.2, 0.9, noise(P * np.array([1, 1, 0.3]) + 9, 30)), RUST, 0.55)
    f = (v * 4) % 1
    p.put(sm(0.12, 0.0, np.minimum(f, 1 - f)), 0xc08a5c, 0.45)
    # Smaller rivets between the bars.
    q = (u * 20 + 0.5) % 1 - 0.5
    d = np.hypot(q * 0.085, (f - 0.5) * 0.036)
    outer = (v > 0.75)
    p.put(outer * sm(0.0085, 0.0060, d), IRON_DARK, 0.8)
    return p.put(outer * sm(0.0060, 0.0045, d), 0xc99c70, 0.9).c


for nm, s, high, thick, us in (('low', HOOP_LOW, 0.0195, 0.0085, 21), ('high', HOOP_HIGH, 0.0130, 0.0070, 18)):
    fn, ax = hoop(s, high, thick, 0.012)
    add(f'hoop_{nm}', fn, us, SQUARE_U, (560, 92), paint_hoop, head_only, ao=0.4, axis=ax)


def rivet(angle, s, r=0.0125):
    """A big iron rivet's head, where a bar crosses a hoop."""
    r0, z0 = (float(x) for x in CAGE(np.array(s)))
    n = np.array([math.sin(angle), -math.cos(angle), 0.15])
    c = np.array([(r0 + 0.020) * math.sin(angle), CY - (r0 + 0.020) * math.cos(angle), z0])
    side = np.array([math.cos(angle), math.sin(angle), 0])

    def fn(u, v, fine):
        a = u * 2 * PI
        k = np.interp(v, [0, 0.55, 1.0], [1.0, 0.78, 0.01]) * r
        h = np.interp(v, [0, 0.55, 1.0], [-0.002, 0.008, 0.0115])
        return cage(c + n * h[..., None] + side * (k * np.cos(a))[..., None] + np.array([0, 0, 1.0]) * (k * np.sin(a))[..., None])
    return fn, c - n * 0.05


for i, (deg, mir) in enumerate(((36, True), (90, True), (144, True), (180, False))):
    for j, s in enumerate((HOOP_LOW, HOOP_HIGH)):
        fn, c = rivet(math.radians(deg), s, 0.0135 if j == 0 else 0.0105)
        add(f'rivet{i}{j}', fn, 6, [0, 0.55, 1.0], (28, 18), lambda u, v, P, N: rusty(u, v, P, N, 0x9a7256, 0.25).put(v < 0.2, IRON_DARK, 0.8).c, head_only, mirror=mir, ao=0.3, axis=lambda P, c=c: c)


def crown(u, v, fine):
    """The plate the bars meet in."""
    t = turn(u)
    r, z = np.interp(v, [0, 0.35, 0.7, 1.0], [0.062, 0.066, 0.050, 0.001]), np.interp(v, [0, 0.35, 0.7, 1.0], [1.800, 1.812, 1.820, 1.821])
    return ring(t, r, r, CY, z)


add('crown', crown, 10, [0, 0.35, 0.7, 1.0], (70, 40), lambda u, v, P, N: rusty(u, v, P, N, 0x7a5844).put(gauss(v - 0.52, 0.04), IRON_DARK, 0.6).c, head_only, ao=0.4)
# The ring it hung by, fallen over, and its chain trailing down over the bars behind his left ear.
CH = math.radians(162)
OUT, SIDE = np.array([math.sin(CH), -math.cos(CH), 0]), np.array([math.cos(CH), math.sin(CH), 0])
link('ring', np.array([0, CY, 1.826]) + OUT * 0.024, OUT, SIDE, head_only, 0.038, 0.038, 0.0075, sides=10)
TRAIL = [(0.092, 1.822), (0.156, 1.812), (0.218, 1.792), (0.274, 1.748), (0.315, 1.690), (0.336, 1.624), (0.340, 1.557), (0.336, 1.490)]
for i, (r, z) in enumerate(TRAIL):
    a, b = TRAIL[max(i - 1, 0)], TRAIL[min(i + 1, len(TRAIL) - 1)]
    along = OUT * (b[0] - a[0]) + np.array([0, 0, b[1] - a[1]])
    up = np.cross(along, SIDE)
    link(f'link{i}', np.array([0, CY, z]) + OUT * r, along, SIDE if i % 2 == 0 else (up + 0.8 * SIDE * np.linalg.norm(up) if i < 4 else up), head_only, 0.040, 0.0235, 0.0080, opened=0.5 if i == len(TRAIL) - 1 else 0.0, sides=6)

result = M.finish()
