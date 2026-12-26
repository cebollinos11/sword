"""
Generates the Snake Body: a cobra assassin of the desert, lean and still. A broad flared hood, marked with a ring and dark
bars behind and plated in cream before, a low blunt head leaning out of it, and a long slender banded tail held in an S. A crossed
Team-coloured coat with long split skirts, a wide dark sash with throwing blades and vials of venom.

    python art/build_snake.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('snake')
add = M.add

# ---- colours (sRGB)
SAND, SAND_DARK, SAND_LIGHT = 0xbd8f4c, 0x7b5326, 0xe2be7e
CREAM, CREAM_DARK, CREAM_LIGHT = 0xe4d3a6, 0xa2824e, 0xf7ecca
BAND, BAND_LIGHT = 0x37241b, 0x6a4a30
SASH, SASH_DARK, SASH_LIGHT = 0x3a3140, 0x17131b, 0x685a6c
LINEN, LINEN_DARK, LINEN_LIGHT = 0xa38e66, 0x55442c, 0xcbb98e
TROUSER, TROUSER_DARK = 0x4e4344, 0x241d20
EMERALD, EMERALD_DARK, EMERALD_LIGHT = 0x17a565, 0x07432c, 0x8df0bd
BRASS, BRASS_DARK = 0xb98f45, 0x4a3414
STEEL = 0x99a1a6
DUST = 0x8a7350
head_only = bc.rigid('head')
INSIDE = lambda P: P * np.array([0.0, 0.0, 1.0])
NECK = falling(1.50, 1.68)


def at(p, weights=bc.drape_weights):
    """The weights of the clothes at `p`, for something hung there that must not bend."""
    w = weights(Vector(tuple(float(k) for k in p)))
    return lambda q: w


# ================================================================ scales


def lozenges(a, b):
    """Smooth snake's scales in slanting rows, one per unit of `a` across and of `b` along: (edge 0..1 at the seams, crown 0..1, a random id)."""
    p, q = a + b, a - b
    i, j = np.floor(p), np.floor(q)
    x, y = np.abs(p - i - 0.5) * 2, np.abs(q - j - 0.5) * 2
    d = (x ** 4 + y ** 4) ** 0.25
    ident = np.modf(np.abs(np.sin(i * 57.1 + j * 113.7) * 43758.5))[0]
    return sm(0.70, 0.98, d), sm(1.0, 0.15, d), ident


def belly(b, soft=0.12):
    """Broad belly plates, one per unit of `b`: (edge, crown)."""
    y = b - np.floor(b)
    return sm(soft, 0.0, np.minimum(y, 1 - y)), sm(0.0, 0.75, y) * sm(1.0, 0.85, y)


def paint_scales(P, cell, base=SAND, dark=SAND_DARK, light=SAND_LIGHT, seam=0.55):
    e, c, i = cell
    p = Paint(e.shape, base)
    p.put(sm(0.55, 1.0, i), light, 0.28).put(sm(0.4, 0.0, i), dark, 0.22)
    p.put(sm(0.2, 1.1, fbm(P + 3, 9)), dark, 0.32)
    p.put(c, light, 0.30).put(e, dark, seam)
    return p.mul(1 + 0.05 * noise(P, 120))


def paint_plates(P, cell, seam=0.55):
    e, c = cell
    p = Paint(e.shape, CREAM)
    p.put(sm(0.2, 1.1, fbm(P + 7, 11)), CREAM_DARK, 0.32).put(c, CREAM_LIGHT, 0.40).put(e, CREAM_DARK, seam)
    return p.mul(1 + 0.04 * noise(P, 120))


def limb(path, radii, ref, relief=None, sup=2.0):
    """A `tube` whose radius has `relief(u, v, fine)` metres added."""
    t = np.linspace(0, 1, len(path))
    c, r, ref = CubicSpline(t, np.array(path, float)), PchipInterpolator(t, np.array(radii, float)), np.array(ref, float)

    def fn(u, v, fine):
        a = c(v, 1)
        a = a / np.linalg.norm(a, axis=-1, keepdims=True)
        w = ref - a * (a @ ref)[..., None]
        w = w / np.linalg.norm(w, axis=-1, keepdims=True)
        s = np.cross(w, a)
        cs, sn = np.cos(u * 2 * PI), np.sin(u * 2 * PI)
        q = (np.abs(cs) ** sup + np.abs(sn) ** sup) ** (-1 / sup)
        rr, d = r(v), (relief(u, v, fine) if relief else 0.0)
        return c(v) + s * ((rr[..., 0] + d) * cs * q)[..., None] + w * ((rr[..., 1] + d) * sn * q)[..., None]

    return fn


def coil(s, t):
    """The trim: a snake winding along the band with a lozenge in each bend (`s`, `t` as `runes`). A mask."""
    y = t * 2 - 1
    x = s - np.floor(s)
    body = np.abs(y - 0.58 * np.sin(2 * PI * s)) < 0.23
    eye = lambda cx, cy: np.abs(x - cx) * 5.5 + np.abs(y - cy) * 1.7 < 0.62
    return (body | eye(0.25, -0.48) | eye(0.75, 0.48)) & (np.abs(y) < 0.92)


def brass(u, v, P, N):
    return metal(Paint(u.shape, BRASS), P, N, 1.0, 0.0).put(sm(0.3, 1.0, noise(P, 70)), BRASS_DARK, 0.35).c


def wrappings(n, slant, depth=0.004, seed=0.0):
    """Cloth wound `n` turns along a limb: relief(u, v, fine), and (how far across its turn, the turn's number) of a point."""
    def lay(u, v):
        s = v * n + slant * np.sin(u * 2 * PI + seed) + 0.12 * np.sin(u * 4 * PI + seed * 3)
        return s - np.floor(s), np.floor(s)

    def relief(u, v, fine):
        if not fine:
            return 0.0
        y, k = lay(u, v)
        return depth * (sm(0.0, 0.12, y) * (1 - 0.7 * y)) + 0.0012 * noise2(u * 9 + k * 3, y * 4, seed)
    return relief, lay


def paint_wrap(base, dark, light, lay):
    def paint(u, v, P, N):
        y, k = lay(u, v)
        p = Paint(u.shape, base)
        cloth(p, P, 0.10)
        p.mul(1 + 0.09 * np.sin(k * 2.3))
        p.put(sm(0.2, 1.1, fbm(P, 16)), dark, 0.35)
        p.put(sm(0.35, 0.0, 1 - y), dark, 0.70).put(gauss(y - 0.10, 0.07), light, 0.60)
        p.put(np.abs(noise2(u * 26, y * 5 + k * 7, 3)) > 0.95, light, 0.25)
        return p
    return paint


# ================================================================ the coat above the waist (Team colour), crossed left over right
COAT = profile([  # z: half width, half depth, y of the middle
    (1.02, 0.128, 0.096, 0.0), (1.10, 0.108, 0.084, 0.0), (1.18, 0.108, 0.085, 0.0), (1.28, 0.134, 0.098, -0.002), (1.38, 0.160, 0.110, -0.002), (1.47, 0.166, 0.100, 0.004),
    (1.54, 0.128, 0.080, 0.010), (1.59, 0.076, 0.066, 0.010), (1.625, 0.066, 0.062, 0.010)])
TOP, VEE = 1.600, 1.400
Z0 = 1.10


def coat_top(t):
    """The neckline: a V in front, round the neck behind."""
    return VEE + (TOP - VEE) * np.clip(np.abs(t) / 1.05, 0, 1)


def surf(t, z, off=0.0):
    rx, ry, y0 = COAT(z)
    return ring(t, rx + off, ry + off, y0, z)


def coat(u, v, fine):
    t = turn(u)
    z = Z0 + v * (coat_top(t) - Z0)
    d = 0.0
    if fine:
        # Drawn tight into the sash, and slanting with the wrap across the chest.
        d = 0.0045 * np.cos(t * 13 + 2 * noise2(t * 2, z * 4, 2)) * sm(1.30, 1.14, z)
        d = d + 0.005 * np.cos((z - 0.30 * t) * 62 + 2.2 * noise2(t * 2, z * 5, 5)) * sm(1.18, 1.27, z) * sm(1.52, 1.44, z) * (0.4 + 0.6 * sm(0.2, 1.1, np.abs(t)))
        d = d + 0.004 * noise2(t * 3, z * 11, 9)
    return surf(t, z, d)


def paint_coat(u, v, P, N):
    t, z = turn(u), P[..., 2]
    p = Paint(u.shape, 0xd2d2d2)
    cloth(p, P, 0.06)
    p.put(sm(0.0, -1.0, np.cos((z - 0.30 * t) * 62 + 2.2 * noise2(t * 2, z * 5, 5))) * sm(1.18, 1.27, z), TEAM_DARK, 0.26)
    p.put(sm(0.0, -1.0, np.cos(t * 13 + 2 * noise2(t * 2, z * 4, 2))) * sm(1.32, 1.14, z), TEAM_DARK, 0.45)
    p.put(sm(0.3, 1.0, N[..., 2]) * sm(1.44, 1.50, z), TEAM_LIGHT, 0.35)
    # The panel beneath is in the shadow of the one over it.
    over = z - VEE - 0.255 * t
    p.put((np.abs(t) < 1.2) * sm(0.075, 0.0, over) * (over > 0) * (t < 0), TEAM_DARK, 0.55)
    p.put(gauss(np.abs(t) - PI, 0.012), TEAM_DARK, 0.6)
    return p.put(sm(0.4, 1.1, fbm(P + 9, 10)), 0x8d8371, 0.28).c


add('coat', coat, 22, [0, 0.12, 0.28, 0.48, 0.68, 0.86, 1.0], (430, 230), paint_coat, bc.trunk_weights, team=True)


def chest(u, v, fine):
    t = (u * 2 - 1) * 1.25
    z = 1.33 + v * 0.27
    e, c = belly(z * 32)
    return surf(t, z, -0.010 + (0.003 * c - 0.002 * e if fine else 0.0))


def paint_chest(u, v, P, N):
    p = paint_plates(P, belly(P[..., 2] * 32))
    x = np.abs(P[..., 0])
    p.put(sm(0.045, 0.060, x), paint_scales(P, lozenges(P[..., 0] * 48, P[..., 2] * 48)).c, 0.9)
    return p.put(sm(1.45, 1.38, P[..., 2]), SAND_DARK, 0.5).c


add('chest', chest, 6, 4, (90, 80), paint_chest, bc.trunk_weights, closed=False, axis=INSIDE, bump=0.8)


def ribbon(ts, zs, width, off, bulge=0.004):
    """A strip lying on the coat along the headings `ts` and heights `zs`: v along it, u across."""
    k = np.linspace(0, 1, len(ts))
    ft, fz, fw, fo = PchipInterpolator(k, ts), PchipInterpolator(k, zs), PchipInterpolator(np.linspace(0, 1, len(width)), width), PchipInterpolator(np.linspace(0, 1, len(off)), off)

    def fn(u, v, fine):
        t, z = ft(v), fz(v)
        rx = COAT(z)[0]
        dt, dz = ft(np.clip(v + 0.02, 0, 1)) - ft(np.clip(v - 0.02, 0, 1)), fz(np.clip(v + 0.02, 0, 1)) - fz(np.clip(v - 0.02, 0, 1))
        n = np.maximum(np.hypot(rx * dt, dz), 1e-9)
        a = (u - 0.5) * fw(v)
        d = fo(v) + bulge * np.sin(PI * u)
        return surf(t - a * dz / n / rx, z + a * rx * dt / n, d)
    return fn


def paint_lapel(n):
    def paint(u, v, P, N):
        p = Paint(u.shape, SASH)
        cloth(p, P, 0.10)
        e = np.minimum(u, 1 - u)
        p.put((e > 0.15) & coil(v * n, (u - 0.15) / 0.70), CREAM, 0.92)
        p.put(np.abs(e - 0.10) < 0.030, BRASS, 0.9).put(e < 0.05, SASH_DARK, 0.8)
        return p.put(sm(0.4, 1.1, fbm(P, 18)), SASH_DARK, 0.30).c
    return paint


LAPEL_V = [0, 0.14, 0.28, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90, 1.0]
add('lapel_under', ribbon([-PI, -2.2, -1.5, -1.05, -0.5, 0.0, 0.22], [1.606, 1.606, 1.604, 1.598, 1.500, 1.402, 1.355], [0.040, 0.044, 0.048, 0.046], [0.006, 0.010, 0.008, 0.006]), 2, LAPEL_V, (50, 230), paint_lapel(8), bc.trunk_weights, closed=False, axis=INSIDE)
add('lapel_over', ribbon([PI, 2.2, 1.5, 1.05, 0.5, 0.0, -0.45, -0.95], [1.606, 1.606, 1.604, 1.598, 1.500, 1.402, 1.290, 1.150], [0.040, 0.046, 0.052, 0.050], [0.006, 0.012, 0.013, 0.012]), 2, LAPEL_V + [], (56, 300), paint_lapel(10.5), bc.trunk_weights, closed=False, axis=INSIDE)

# ================================================================ its skirts (Team colour): split in front, forked behind like a tongue
SKIRT = profile([(0.18, 0.290, 0.300, 0.050), (0.45, 0.250, 0.235, 0.028), (0.70, 0.212, 0.180, 0.010), (0.88, 0.180, 0.144, 0.002), (0.98, 0.156, 0.120, 0.0), (1.08, 0.124, 0.096, 0.0)])
S0 = 1.08
SPLIT = -0.10


def hem(t):
    b = PI - np.abs((t + PI) % (2 * PI) - PI)  # from the middle of the back
    f = PI - b
    return 0.375 - 0.075 * gauss(f - 0.62, 0.32) - 0.155 * gauss(b - 0.52, 0.30)


def skirt_at(u, v):
    """(heading, height) of a point of the skirt."""
    z = S0 - v * 0.76
    gap = -0.26 + 0.30 * sm(1.0, 0.72, z) + 0.36 * sm(0.80, 0.30, z)
    t = SPLIT + gap + u * (2 * PI - 2 * gap)
    return t, S0 - v * (S0 - hem(t))


FOLDS = 9
skirt_fold = lambda u, z: np.cos(FOLDS * 2 * PI * u + 0.7 * np.sin(z * 5))


def skirt_surf(t, z, d):
    rx, ry, y0 = SKIRT(z)
    return ring(t, rx + d, ry + d, y0, z)


def skirt(u, v, fine):
    t, z = skirt_at(u, v)
    low = sm(1.02, 0.55, z)
    d = 0.004 + low * 0.013 * skirt_fold(u, z) + 0.016 * sm(0.10, 0.0, u) - 0.008 * sm(0.90, 1.0, u)
    if fine:
        d = d + low * (0.004 * np.cos(FOLDS * 6 * PI * u + 1.3) + 0.006 * noise2(u * 22, z * 3, 5)) + 0.003 * np.cos(u * 2 * PI * 34) * sm(0.90, 1.02, z) + 0.002 * noise2(u * 60, z * 9, 7)
    return skirt_surf(t, z, d)


def paint_skirt(u, v, P, N):
    t, z = skirt_at(u, v)
    p = Paint(u.shape, 0xdadada)
    cloth(p, P, 0.06)
    low, f = sm(1.04, 0.65, z), skirt_fold(u, z)
    p.put(low * sm(0.0, -1.0, f), TEAM_DARK, 0.58).put(low * sm(0.25, 1.0, f), 0xffffff, 0.45)
    p.put(sm(0.90, 1.02, z) * sm(0.0, -1.0, np.cos(u * 2 * PI * 34)), TEAM_DARK, 0.4)
    # The trim along the hem and up both edges of the split.
    rx = SKIRT(z)[0]
    side, down = np.minimum(u, 1 - u) * 5.6 * rx, (z - hem(t)) * 0.93
    e = np.minimum(side, down)
    p.put(e < 0.062, 0x4e4e4e, 0.92)
    along = np.where(side < down, z * 10.5, t * rx * 10.5)
    p.put((e > 0.012) & (e < 0.050) & coil(along, (e - 0.012) / 0.038), TEAM_LIGHT, 0.95)
    p.put(e < 0.007, TEAM_LIGHT, 0.7).put(np.abs(e - 0.0555) < 0.0025, TEAM_LIGHT, 0.6)
    p.put(sm(0.4, 1.1, fbm(P + 9, 8)), 0x8d8371, 0.30)
    return p.put(sm(0.50, 0.20, z + 0.07 * noise(P, 12) + 0.03 * noise(P, 50)), 0x7d6c54, 0.42).c


def skirt_weights(p):
    """Hanging cloth, passing gently from leg to leg behind; under the tail it stays more with the hips."""
    w = bc.drape_weights(p)
    k = bc.smooth(0.24, 0.05, abs(p.x)) * bc.smooth(0.04, 0.14, p.y) * bc.smooth(0.40, 0.82, p.z) * 0.70
    return bc.blend(w, {'hips': 1}, k)


add('skirt', skirt, 36, [0, 0.12, 0.27, 0.44, 0.62, 0.80, 0.92, 1.0], (760, 380), paint_skirt, skirt_weights, closed=False, team=True, axis=INSIDE, bump=0.9)

# ================================================================ the sash, wound broad, and what is stuck in it
SASHP = profile([(0.985, 0.166, 0.130, 0.0), (1.02, 0.156, 0.121, 0.0), (1.09, 0.132, 0.106, 0.0), (1.15, 0.124, 0.100, 0.0), (1.205, 0.122, 0.098, 0.0)])
SW0, SW1 = 0.990, 1.200


def sash_turns(t, z):
    s = (z - SW0) / 0.042 + 0.55 * np.sin(t) + 0.30 * np.sin(2 * t + 1)
    return s - np.floor(s), np.floor(s)


def sash_at(t, z, off=0.0):
    rx, ry, y0 = SASHP(z)
    return ring(t, rx + off, ry + off, y0, z)


def sash(u, v, fine):
    t = turn(u)
    z = SW0 + v * (SW1 - SW0) + 0.014 * np.sin(t)
    d = 0.012 * np.sin(PI * np.clip(v, 0, 1)) ** 0.6 - 0.010
    if fine:
        y, k = sash_turns(t, z)
        d = d + 0.005 * sm(0, 0.15, y) * (1 - 0.6 * y) + 0.0025 * np.cos(y * 14 + 2 * noise2(t * 3, k * 3, 2))
    return sash_at(t, z, d + 0.006)


def paint_sash(u, v, P, N):
    t, z = turn(u), P[..., 2]
    y, k = sash_turns(t, z)
    p = Paint(u.shape, SASH)
    cloth(p, P, 0.12)
    p.mul(1 + 0.10 * np.sin(k * 2.1))
    p.put(sm(0.35, 0.0, 1 - y), SASH_DARK, 0.8).put(gauss(y - 0.14, 0.08), SASH_LIGHT, 0.75).put(gauss(np.cos(y * 14 + 2 * noise2(t * 3, k * 3, 2)) - 1, 0.35), SASH_LIGHT, 0.25)
    return p.put(sm(0.3, 1.1, fbm(P, 14)), SASH_DARK, 0.35).c


add('sash', sash, 20, [0, 0.10, 0.38, 0.68, 0.92, 1.0], (380, 90), paint_sash, robe_weights)

# A pale cord round the middle of it, and the clasp.
CORD_Z = lambda t: 1.092 + 0.012 * np.sin(t)
add('cord', lambda u, v, fine: sash_at(turn(v), CORD_Z(turn(v)) + 0.0085 * np.sin(u * 2 * PI), 0.012 + 0.0085 * np.cos(u * 2 * PI)), 4, 18, (22, 330),
    lambda u, v, P, N: Paint(u.shape, LINEN_LIGHT).mul(0.80 + 0.25 * np.sin(v * 420 + u * 2 * PI)).put(sm(0.3, 1, noise(P, 40)), LINEN_DARK, 0.4).c, robe_weights)
CLASP = np.array([0.0, float(sash_at(np.array(0.0), np.array(1.092), 0.020)[1]), 1.092])


def clasp(u, v, fine):
    """A cobra's hood in brass, point down, round an emerald: v from its middle out."""
    a = u * 2 * PI
    w = 0.048 * (1 + 0.22 * np.cos(a)) * np.sin(a)
    h = 0.050 * np.cos(a) - 0.006
    r = np.interp(v, [0, 0.42, 0.55, 0.85, 1], [0, 0.46, 0.56, 0.94, 1.0])
    y = -np.interp(v, [0, 0.2, 0.42, 0.55, 0.85, 1], [0.022, 0.019, 0.009, 0.013, 0.010, -0.006])
    return CLASP + xyz(w * r, y, h * r)


def paint_clasp(u, v, P, N):
    p = metal(Paint(u.shape, BRASS), P, N, 1.0, 0.0)
    a = u * 2 * PI
    p.put((v > 0.55) & (np.abs((u * 14) % 1 - 0.5) < 0.09), BRASS_DARK, 0.8).put(np.abs(v - 0.50) < 0.05, BRASS_DARK, 0.9)
    g = v < 0.46
    p.put(g, EMERALD).put(g * sm(0.1, 0.46, v), EMERALD_DARK, 0.65)
    return p.put(g * gauss(np.hypot(v * np.sin(a) + 0.14, v * np.cos(a) - 0.17), 0.10), EMERALD_LIGHT, 0.95).c


add('clasp', clasp, 14, [0, 0.22, 0.42, 0.55, 0.85, 1.0], (90, 80), paint_clasp, at(CLASP, robe_weights), axis=lambda P: CLASP + np.array([0, 0.06, 0]), ao=0.5)


# ---- throwing blades, stuck slantwise through the sash at his right
def blade(t, z, lean):
    """A flat knife with a ring at its end, on the sash at heading `t`; v from the ring to the point."""
    x = np.array([np.cos(t), np.sin(t), 0.0])
    out = np.array([np.sin(t), -np.cos(t), 0.0])
    o = sash_at(np.array(t), np.array(z), 0.022)
    along = x * math.sin(lean) + np.array([0, 0, -math.cos(lean)]) + out * 0.13
    across = np.cross(along, out)
    f = profile([(0, 0.001, 0.004), (0.05, 0.010, 0.004), (0.14, 0.0095, 0.004), (0.20, 0.0050, 0.004), (0.46, 0.0055, 0.005), (0.50, 0.0145, 0.004), (0.64, 0.0165, 0.004), (1.0, 0.0008, 0.0008)])

    def fn(u, v, fine):
        w, d = f(v)
        a = u * 2 * PI
        return o + along * ((v - 0.40) * 0.205)[..., None] + across * (w * np.cos(a))[..., None] + out * (d * np.sin(a))[..., None]
    return fn, o


def paint_blade(u, v, P, N):
    p = metal(Paint(u.shape, STEEL), P, N, 0.8, 0.1)
    e = np.abs(np.cos(u * 2 * PI))
    p.put(v > 0.49, 0x6d767c, 0.6).put((v > 0.49) & (e > 0.55), 0xe6ecec, 0.85)
    grip = (v > 0.19) & (v < 0.47)
    p.put(grip, 0x7a2f26).put(grip & (np.abs((v * 34 + u) % 1 - 0.5) < 0.18), 0x35130f, 0.8)
    return p.put((v > 0.05) & (v < 0.13) & (e < 0.5), 0x101010, 0.9).c


for i, (t, z, lean) in enumerate([(-0.52, 1.158, -0.42), (-0.78, 1.154, -0.40), (-1.04, 1.146, -0.38), (-1.30, 1.138, -0.36)]):
    fn, o = blade(t, z, lean)
    add(f'blade{i}', fn, 4, [0, 0.10, 0.20, 0.46, 0.52, 0.66, 1.0], (22, 90), paint_blade, at(o, robe_weights), ao=0.5)


# ---- vials of venom, on thongs at his left
def paint_vial(u, v, P, N):
    p = Paint(u.shape, EMERALD)
    p.put(sm(0.45, 0.30, v), 0x9fb8a0, 0.75).put(gauss(v - 0.40, 0.03), EMERALD_LIGHT, 0.7)
    p.put(sm(0.7, 1.0, v), EMERALD_DARK, 0.7).put(gauss(((u + 0.15) % 1) - 0.42, 0.045) * (v > 0.2) * (v < 0.9), 0xeafff2, 0.85)
    p.put(v < 0.19, 0x8a6238).put((v < 0.19) & (np.abs((v * 26) % 1 - 0.5) < 0.2), 0x3a2614, 0.7)
    return p.put(np.abs(v - 0.20) < 0.022, 0x2a1c12).c


for i, (t, z, l) in enumerate([(0.42, 1.000, 0.088), (0.66, 0.980, 0.100), (0.90, 1.000, 0.082)]):
    o = skirt_surf(np.array(t), np.array(z - 0.04), 0.036)
    path = [tuple(o + np.array([0, 0, k * l + 0.03])) for k in (0.0, -0.17, -0.30, -0.55, -0.85, -1.0)]
    add(f'vial{i}', tube(path, [(0.0085, 0.0085), (0.0085, 0.0085), (0.0135, 0.0135), (0.0165, 0.0165), (0.0155, 0.0155), (0.001, 0.001)], (0.1, -1, 0)), 7, [0, 0.19, 0.28, 0.55, 0.85, 1.0], (50, 80), paint_vial, at(o), ao=0.4)
    top, up = o + np.array([0, 0, 0.026]), sash_at(np.array(t), np.array(1.095), 0.012)
    add(f'thong{i}', tube([tuple(top), tuple((top + up) / 2 + np.array([0.0, -0.006, 0])), tuple(up)], [(0.0035, 0.0035)] * 3, (1, 0.2, 0)), 3, 2, (8, 30), lambda u, v, P, N: Paint(u.shape, 0x8a6238).mul(0.8 + 0.2 * np.sin(v * 60)).c, at(o))


# ---- the ends of the sash, knotted at his left hip
def sash_end(t0, length, half, seed):
    def fn(u, v, fine):
        a = u * 2 - 1
        z = 1.030 - v * length - 0.030 * (1 - np.abs(a)) * sm(0.85, 1.0, v)
        t = t0 + a * half * (0.55 + 0.45 * v) / 0.17 + 0.05 * np.sin(v * 4 + seed)
        d = 0.030 + 0.006 * np.cos(a * 4 + seed) + 0.012 * v + (0.003 * np.cos(a * 11 + 3 * v) if fine else 0)
        return skirt_surf(t, z, d)
    return fn


def paint_end(u, v, P, N):
    e = np.minimum(u, 1 - u)
    p = Paint(u.shape, SASH)
    cloth(p, P, 0.12)
    p.put(sm(0.2, -1.0, np.cos((u * 2 - 1) * 11 + 3 * v)), SASH_DARK, 0.6)
    p.put((v > 0.76) & (v < 0.90) & coil(u * 1.5 + 0.1, (v - 0.76) / 0.14), CREAM, 0.9)
    return p.put((np.abs(v - 0.74) < 0.010) | (np.abs(v - 0.915) < 0.010), BRASS, 0.9).put(e < 0.03, SASH_LIGHT, 0.6).c


add('end0', sash_end(1.42, 0.46, 0.036, 1.0), 2, 6, (70, 190), paint_end, skirt_weights, closed=False, axis=INSIDE)
add('end1', sash_end(1.70, 0.34, 0.034, 3.0), 2, 5, (66, 150), paint_end, skirt_weights, closed=False, axis=INSIDE)
KNOT = tuple(sash_at(np.array(1.50), np.array(1.045), 0.022))
add('knot', slab(KNOT, (0.024, 0.032, 0.030), 2.4, 0.0), 7, [0.0, 0.3, 0.6, 0.85, 1.0], (50, 50), lambda u, v, P, N: cloth(Paint(u.shape, SASH), P, 0.15).put(np.abs(np.sin(P[..., 2] * 260 + P[..., 1] * 90)) < 0.35, SASH_DARK, 0.7).c, at(KNOT))

# ================================================================ legs: dark trousers, wound at the calf, split-toed boots


def trouser_relief(u, v, fine):
    d = 0.006 * np.sin(PI * v) * np.cos(u * 6 * PI + 5 * v)
    return d + (0.005 * np.cos(v * 46 + 2 * np.sin(u * 2 * PI)) * sm(0.45, 0.85, v) + 0.004 * noise2(u * 7, v * 8, 3) if fine else 0.0)


def paint_trouser(u, v, P, N):
    p = Paint(u.shape, TROUSER)
    cloth(p, P, 0.13)
    p.put(sm(0.2, -1.0, np.cos(v * 46 + 2 * np.sin(u * 2 * PI))) * sm(0.45, 0.85, v), TROUSER_DARK, 0.6)
    return p.put(sm(0.2, 1.1, fbm(P, 12)), TROUSER_DARK, 0.4).put(sm(0.4, 1.0, noise(P + 4, 20)), DUST, 0.25).c


add('trouser', limb([(0.094, 0.008, 0.84), (0.098, 0.004, 0.72), (0.1, -0.004, 0.60), (0.1, -0.002, 0.52), (0.1, 0.006, 0.445), (0.1, 0.010, 0.415)],
                    [(0.030, 0.028), (0.060, 0.062), (0.062, 0.066), (0.066, 0.070), (0.064, 0.070), (0.045, 0.050)], (0, 1, 0), trouser_relief), 9, [0, 0.2, 0.4, 0.6, 0.78, 0.92, 1.0], (150, 150), paint_trouser, bc.leg_weights, mirror=True)
CALF_R, CALF_LAY = wrappings(7, 0.55, 0.005, 1.0)
calf_paint = paint_wrap(LINEN, LINEN_DARK, LINEN_LIGHT, CALF_LAY)
add('calf', limb([(0.1, 0.008, 0.445), (0.1, 0.012, 0.36), (0.1, 0.010, 0.27), (0.1, 0.005, 0.175)], [(0.050, 0.056), (0.051, 0.059), (0.044, 0.051), (0.038, 0.043)], (0, 1, 0), CALF_R),
    9, 5, (170, 150), lambda *a: calf_paint(*a).put(sm(0.42, 0.36, a[2][..., 2]) * 0 + sm(0.395, 0.43, a[2][..., 2]), LINEN_DARK, 0.6).c, bc.leg_weights, mirror=True)


def paint_boot(u, v, P, N):
    p = Paint(u.shape, 0x443a40)
    cloth(p, P, 0.12)
    z = P[..., 2]
    p.put(sm(0.2, 1.1, fbm(P, 18)), SASH_DARK, 0.4)
    # Hooks up the heel; a cord tied at the ankle.
    p.put((P[..., 1] > 0.03) & (np.abs(P[..., 0] - 0.1) < 0.006) & (np.abs((z * 46) % 1 - 0.5) < 0.28), BRASS, 0.9)
    c = z - 0.118 - 0.010 * np.sin(u * 2 * PI)
    p.put(np.abs(c) < 0.013, 0x120e12, 0.8).put(np.abs(c) < 0.008, LINEN_LIGHT).put((np.abs(c) < 0.008) & (np.abs((u * 24 + c * 60) % 1 - 0.5) < 0.16), LINEN_DARK, 0.7)
    p.put(sm(0.016, 0.010, z), 0x14100f, 0.9)
    return dirt(p, P, 0.10, DUST, 0.45).c


add('boot', limb([(0.1, 0.006, 0.212), (0.1, 0.005, 0.190), (0.1, 0.004, 0.130), (0.1, 0.004, 0.080), (0.1, 0.002, 0.035)], [(0.037, 0.043), (0.046, 0.052), (0.041, 0.047), (0.040, 0.052), (0.041, 0.056)], (0, 1, 0),
                 lambda u, v, fine: 0.003 * np.cos(v * 40) * gauss(v - 0.62, 0.2) if fine else 0.0), 9, [0, 0.2, 0.5, 0.75, 1.0], (140, 90), paint_boot, bc.leg_weights, mirror=True)
FOOT = profile([  # v from the heel: y, half width, top, x
    (0.0, 0.066, 0.002, 0.028, 0.100), (0.08, 0.060, 0.034, 0.066, 0.100), (0.34, 0.010, 0.040, 0.098, 0.100), (0.62, -0.060, 0.043, 0.068, 0.100),
    (0.86, -0.120, 0.046, 0.048, 0.102), (1.0, -0.152, 0.036, 0.036, 0.103)])


def foot(u, v, fine):
    y, w, top, x = FOOT(v)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    q = np.sign(s) * np.abs(s) ** np.where(s < 0, 0.45, 0.9)
    return xyz(x + w * np.sign(c) * np.abs(c) ** 0.8, y, np.maximum(top / 2 + top / 2 * q + (0.002 * np.cos(y * 230) * gauss(y + 0.07, 0.03) * (s > 0) if fine else 0), 0.002))


add('foot', foot, 9, [0, 0.08, 0.34, 0.64, 0.88, 1.0], (110, 100), paint_boot, bc.foot_weights, mirror=True)
add('toe_big', tube([(0.080, -0.120, 0.024), (0.078, -0.155, 0.025), (0.077, -0.190, 0.022), (0.078, -0.214, 0.019), (0.079, -0.222, 0.019)], [(0.018, 0.021), (0.0205, 0.022), (0.0205, 0.020), (0.013, 0.014), (0.001, 0.001)], (0, 0, 1)), 6, 4, (50, 50), paint_boot, bc.foot_weights, mirror=True)
add('toe_rest', tube([(0.118, -0.115, 0.024), (0.123, -0.150, 0.024), (0.125, -0.178, 0.020), (0.124, -0.198, 0.016), (0.122, -0.204, 0.016)], [(0.028, 0.021), (0.026, 0.021), (0.024, 0.018), (0.015, 0.012), (0.001, 0.001)], (0, 0, 1)), 6, 4, (50, 50), paint_boot, bc.foot_weights, mirror=True)

# ================================================================ sleeves (Team colour), forearms, wrappings, hands


def sleeve_relief(u, v, fine):
    if not fine:
        return 0.0
    return (0.005 * np.cos(v * 34 + 1.6 * np.sin(u * 2 * PI + 1) + 1.5 * noise2(u * 3, v * 3, 6)) + 0.004 * noise2(u * 6, v * 9, 8)) * sm(0.10, 0.25, v) * sm(0.90, 0.75, v)


def paint_sleeve(u, v, P, N):
    p = Paint(u.shape, 0xd6d6d6)
    cloth(p, P, 0.06)
    f = np.cos(v * 34 + 1.6 * np.sin(u * 2 * PI + 1) + 1.5 * noise2(u * 3, v * 3, 6)) * sm(0.10, 0.25, v) * sm(0.52, 0.48, v)
    p.put(sm(0.1, -1.0, f), TEAM_DARK, 0.40).put(sm(0.3, 1.0, f), TEAM_LIGHT, 0.40)
    # The cuff's band, and the dark inside of the sleeve.
    b = (v - 0.525) / 0.105
    p.put((b > -0.18) & (b < 1.2), 0x4e4e4e, 0.92).put((b > 0) & (b < 1) & coil(u * 9, b), TEAM_LIGHT, 0.95)
    p.put(np.abs(b + 0.12) < 0.05, TEAM_LIGHT, 0.6)
    p.put(sm(0.670, 0.690, v), 0x2e2e2e, 0.95)
    return p.put(sm(0.4, 1.1, fbm(P + 9, 10)), 0x8d8371, 0.28).c


add('sleeve', limb([(0.085, 0.006, 1.492), (0.17, 0, 1.508), (0.27, 0, 1.516), (0.37, 0, 1.512), (0.462, 0, 1.504), (0.474, 0, 1.503), (0.415, 0, 1.512)],
                   [(0.042, 0.050), (0.068, 0.070), (0.064, 0.066), (0.066, 0.072), (0.074, 0.084), (0.069, 0.079), (0.044, 0.046)], (0, 0, 1), sleeve_relief),
    11, [0, 0.10, 0.20, 0.33, 0.46, 0.58, 0.665, 0.83, 1.0], (240, 230), paint_sleeve, arm_weights, mirror=True, team=True)


def arm_cells(u, v):
    return lozenges(u * 10, v * 15)


def paint_arm(u, v, P, N):
    p = paint_scales(P, arm_cells(u, v))
    p.put(sm(-0.35, -0.85, N[..., 2]), CREAM, 0.6)
    p.put(sm(0.3, 0.8, N[..., 2]) * (np.sin(P[..., 0] * 130) > 0.35), BAND, 0.72)  # dark bars across the outside
    return p.c


def arm_relief(u, v, fine):
    if not fine:
        return 0.0
    e, c, _ = arm_cells(u, v)
    return 0.002 * c - 0.0018 * e


add('arm', limb([(0.40, 0, 1.516), (0.48, 0, 1.52), (0.55, 0, 1.52), (0.64, 0, 1.52), (0.775, 0, 1.524)], [(0.040, 0.041), (0.040, 0.042), (0.044, 0.045), (0.040, 0.039), (0.026, 0.024)], (0, 0, 1), arm_relief),
    9, [0, 0.2, 0.32, 0.45, 0.66, 1.0], (130, 140), paint_arm, arm_weights, mirror=True)
FORE_R, FORE_LAY = wrappings(6.5, 0.6, 0.0045, 2.0)
fore_paint = paint_wrap(SASH, SASH_DARK, SASH_LIGHT, FORE_LAY)
add('wrap', limb([(0.590, 0, 1.52), (0.600, 0, 1.52), (0.66, 0, 1.521), (0.73, 0, 1.523), (0.772, 0, 1.524), (0.780, 0, 1.524)], [(0.038, 0.037), (0.0475, 0.047), (0.044, 0.043), (0.036, 0.034), (0.033, 0.030), (0.024, 0.022)], (0, 0, 1), FORE_R),
    9, [0, 0.12, 0.35, 0.62, 0.88, 1.0], (150, 130), lambda *a: fore_paint(*a).c, wrist_weights, mirror=True)


def paint_hand(u, v, P, N):
    """Fine scales, banded knuckles, dark nails; the wrappings run on over the back of the hand."""
    p = paint_scales(P, lozenges(u * 6, v * 10), seam=0.45)
    ang = np.arctan2(P[..., 2] - GRIP[1], P[..., 0] - GRIP[0])
    far = np.hypot(P[..., 0] - GRIP[0], P[..., 2] - GRIP[1]) > 0.02
    p.put(far * gauss(ang - 0.35, 0.10), BAND, 0.7).put(far * gauss(ang + 0.55, 0.07), BAND, 0.55)
    tip = (ang < -1.55) & (ang > -2.5) & (P[..., 0] > GRIP[0] - 0.05) & (P[..., 2] < 1.505)
    p.put(tip, 0x2b1d16)
    back = (P[..., 0] < 0.800) & (np.abs((P[..., 0] * 1.0 + 0.5 * P[..., 1]) * 60 % 1 - 0.5) < 0.42)
    return p.put(P[..., 0] < 0.800, SASH_DARK, 0.9).put(back, SASH, 0.95).c


M.hands(paint_hand, size=0.98, fingers=[(-0.0290, 0.0090, 1.0), (-0.0100, 0.0094, 1.06), (0.0090, 0.0090, 1.02), (0.0270, 0.0078, 0.94)], segs=4)

# ================================================================ the throat, rising out of the collar into the hood


def throat_relief(u, v, fine):
    if not fine:
        return 0.0
    e, c = belly((1.46 + v * 0.27) * 36)
    return 0.003 * c - 0.002 * e


def paint_throat(u, v, P, N):
    z = P[..., 2]
    p = paint_plates(P, belly((1.46 + v * 0.27) * 36))
    return p.put(gauss(z - 1.620, 0.016), BAND, 0.88).put(gauss(z - 1.570, 0.010), BAND, 0.70).put(sm(1.67, 1.70, z), SAND_DARK, 0.4).c


add('throat', limb([(0, 0.004, 1.47), (0, -0.004, 1.545), (0, -0.012, 1.620), (0, 0.006, 1.725)], [(0.036, 0.026), (0.046, 0.036), (0.054, 0.050), (0.052, 0.046)], (0, 1, 0), throat_relief), 12, 5, (170, 130), paint_throat, NECK, ao=0.6, bump=0.8)

# ================================================================ the hood
HZ0, HZ1 = 1.315, 1.806
HOOD = profile([  # z: half width, y of the middle, thickness, how far its rim comes forward
    (1.315, 0.004, 0.156, 0.004, 0.0), (1.36, 0.074, 0.158, 0.014, 0.004), (1.43, 0.176, 0.152, 0.020, 0.014), (1.50, 0.262, 0.142, 0.022, 0.030), (1.57, 0.318, 0.128, 0.022, 0.058),
    (1.635, 0.336, 0.112, 0.022, 0.082), (1.695, 0.308, 0.098, 0.023, 0.084), (1.745, 0.238, 0.084, 0.026, 0.060), (1.780, 0.150, 0.070, 0.026, 0.028), (HZ1, 0.002, 0.054, 0.004, 0.0)])


def hood(u, v, fine):
    z = HZ0 + v * (HZ1 - HZ0)
    w, y0, d, curl = HOOD(z)
    t = turn(u)
    s = np.sin(t)
    x = w * np.sign(s) * np.abs(s) ** 0.90
    back = np.cos(t) < 0
    # Thin at the rim, thicker over the spine; the ribs show through it.
    k = 1 + 0.9 * back * gauss(x, 0.05)
    y = y0 - curl * np.abs(s) ** 2.4 - d * k * np.cos(t)
    if fine:
        rib = np.cos((z + 0.55 * np.abs(x)) * 150) * sm(0.05, 0.10, np.abs(x)) * sm(1.0, 0.86, np.abs(s))
        e, c, _ = hood_cells(x, z)
        y = y - np.sign(np.cos(t)) * (0.0022 * rib + np.where(back, 0.0024 * c - 0.0016 * e, 0.0))
    return xyz(x, y, z)


def hood_cells(x, z):
    # Scales grow outward, as the skin is stretched there.
    return lozenges(np.sign(x) * np.abs(x) ** 0.86 * 27, (z + 0.35 * np.abs(x) ** 1.3) * 27)


def monocle(x, z):
    """The mark on the back: a great ring with bars sweeping out and up under it. Metres to its edge, below 0 inside."""
    ax = np.abs(x)
    r = np.hypot(ax, (z - 1.690) * 0.92)
    ring_ = np.minimum(np.abs(r - 0.052) - 0.0175, r - 0.015)
    bar = lambda z0, th, k: np.abs(z - z0 - k * ax - 0.55 * ax * ax) - th * sm(0.40, 0.10, ax)
    return np.minimum(ring_, np.minimum(np.minimum(bar(1.572, 0.026, 0.12), bar(1.475, 0.022, 0.20)), bar(1.395, 0.018, 0.28)))


def paint_hood(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    t = turn(u)
    s, ax, inside = np.abs(np.sin(t)), np.abs(x), np.cos(t) > 0
    # Behind: ochre scales, the bold mark edged in cream.
    p = paint_scales(P, hood_cells(x, z), seam=0.50)
    p.put(gauss(ax, 0.035), SAND_DARK, 0.35).put(sm(0.80, 1.0, s), SAND_DARK, 0.40)
    m = monocle(x, z) + 0.0025 * noise(P, 60)
    e, c, _ = hood_cells(x, z)
    p.put(sm(0.0145, 0.0105, m), CREAM, 0.92).put(sm(0.0015, -0.0015, m), BAND, 0.96)
    p.put(sm(0.0, -0.004, m) * c, BAND_LIGHT, 0.35).put(sm(0.0145, 0.0105, m) * e, 0x1c120d, 0.45)
    # Before: cream, broad plates down the middle that thin into the stretched skin, warm toward the rim.
    q = paint_plates(P, belly((z + 0.10 * ax) * 36, 0.10), 0.42)
    rib = np.cos((z + 0.55 * ax) * 150)
    k = sm(0.06, 0.12, ax)
    q.put(k, 0xe6d2a0, 0.75).put(k * sm(0.0, -1.0, rib), 0xb08a52, 0.34).put(k * sm(0.4, 1.0, rib), CREAM_LIGHT, 0.40)
    q.put(sm(0.70, 0.98, s), SAND, 0.75).put(sm(0.90, 1.0, s), SAND_DARK, 0.55)
    q.put(sm(0.0165, 0.0135, np.abs(z - 1.560 - 0.12 * ax - 0.55 * ax * ax)) * sm(0.97, 0.90, s), BAND, 0.90)  # one dark bar across the throat
    spot = np.hypot((ax - 0.190) * 0.85, z - 1.680) / 0.021
    q.put(sm(1.2, 0.95, spot), BAND, 0.9)
    q.put(sm(0.3, 1.1, fbm(P + 2, 12)), 0x9a7440, 0.25)
    return p.put(inside, q.c).c


add('hood', hood, [0, 0.05, 0.10, 0.145, 0.185, 0.22, 0.25, 0.28, 0.315, 0.355, 0.40, 0.45, 0.5, 0.55, 0.60, 0.645, 0.685, 0.72, 0.75, 0.78, 0.815, 0.855, 0.90, 0.95, 1.0],
    (np.array([HZ0, 1.36, 1.42, 1.49, 1.56, 1.62, 1.675, 1.72, 1.757, 1.785, HZ1]) - HZ0) / (HZ1 - HZ0), (760, 330), paint_hood, NECK, ao=0.35, bump=0.9)

# ================================================================ the head: low, broad and blunt; v runs from the nape to the snout
HEAD = profile([  # v: y, half width, top, z where it is widest, underside
    (0.00, 0.100, 0.048, 1.786, 1.735, 1.694), (0.12, 0.060, 0.074, 1.814, 1.734, 1.676), (0.27, 0.010, 0.092, 1.830, 1.730, 1.664), (0.42, -0.045, 0.093, 1.831, 1.727, 1.660), (0.56, -0.095, 0.082, 1.817, 1.724, 1.662),
    (0.70, -0.142, 0.067, 1.791, 1.717, 1.666), (0.82, -0.178, 0.054, 1.767, 1.712, 1.670), (0.91, -0.200, 0.040, 1.749, 1.709, 1.676), (0.97, -0.211, 0.024, 1.733, 1.708, 1.686), (1.0, -0.2145, 0.001, 1.711, 1.708, 1.705)])
EYE = np.array([0.0635, -0.114, 1.751])
ER = 0.0215
mouth_z = lambda y: 1.6965 + 0.010 * sm(-0.09, -0.01, y) - 0.005 * gauss(y + 0.115, 0.045)
SHIELDS = np.array([(0, -0.208), (0.013, -0.190), (0.020, -0.158), (0, -0.095), (0.052, -0.092), (0.032, -0.022), (0.068, 0.000), (0.030, 0.045), (0.062, 0.050)])


def shields(P):
    """The great plates on a cobra's crown, from above: (edge 0..1, crown 0..1, id)."""
    x, y = np.abs(P[..., 0]), P[..., 1]
    pts = np.concatenate([SHIELDS, SHIELDS[SHIELDS[:, 0] > 0] * [-1, 1]])
    d = np.stack([np.hypot(x - a, (y - b) * 0.85) for a, b in pts])
    s = np.sort(d, 0)
    return sm(0.0034, 0.0008, s[1] - s[0]), sm(0.03, 0.0, s[0]), np.argmin(d, 0) * 0.37 % 1


def head_at(u, v, fine):
    """u 0.5 is the middle of the crown, 0 the middle of the throat."""
    y, w, top, mid, low = HEAD(v)
    a = (u - 0.5) * 2 * PI
    s, c = np.sin(a), np.cos(a)
    x = w * np.sign(s) * np.abs(s) ** 0.88
    z = np.where(c > 0, mid + (top - mid) * np.abs(c) ** 0.80, mid - (mid - low) * np.abs(c) ** 0.72)
    ax = np.abs(x)
    z = z - 0.005 * gauss(ax, 0.020) * sm(-0.02, -0.07, y) * sm(-0.20, -0.15, y) * (c > 0)  # a shallow furrow down the snout
    eye = gauss(y - EYE[1], 0.030) * gauss(z - EYE[2], 0.020)
    x = x - np.sign(s) * 0.010 * eye  # the sockets
    x = x + np.sign(s) * 0.006 * gauss(y - 0.005, 0.05) * gauss(z - 1.708, 0.022)  # the venom glands
    if fine:
        d = -0.0032 * gauss(z - mouth_z(y), 0.0030) * (y < 0.012)
        x = x + d * s
        e, k, _ = shields(xyz(x, y, z))
        up = sm(0.35, 0.65, c)
        z = z + up * (0.0010 * k - 0.0015 * e)
        e2, k2, _ = side_cells(u, v)
        x = x + s * (1 - up) * (0.0012 * k2 - 0.0010 * e2)
    return xyz(x, y, z)


def side_cells(u, v):
    return lozenges(np.abs(u - 0.5) * 24, v * 13)


def paint_head(u, v, P, N):
    ax, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    c = np.cos((u - 0.5) * 2 * PI)
    p = paint_scales(P, side_cells(u, v), seam=0.38)
    e, k, i = shields(P)
    up = sm(0.40, 0.55, c)
    q = Paint(u.shape, 0xb78746)
    q.put(sm(0.5, 1.0, i), SAND_LIGHT, 0.25).put(k, SAND_LIGHT, 0.32).put(sm(0.2, 1.1, fbm(P + 3, 22)), SAND_DARK, 0.35).put(e, 0x4a2f18, 0.70)
    p.put(up, q.c)
    # A dark chevron over the nape and brow; cream along the lips and beneath, the lip in plates.
    p.put(up * gauss(y - 0.030 - 0.9 * ax + 0.02, 0.011), BAND, 0.72)
    m = z - mouth_z(y)
    p.put(sm(0.030, 0.012, m), CREAM, 0.90)
    f = np.arctan2(ax, -(y + 0.10)) * 0.10 + np.clip(y + 0.10, 0, 1)
    lab = np.abs((f * 48) % 1 - 0.5)
    p.put((m > 0) * sm(0.024, 0.018, m) * sm(0.42, 0.47, lab), CREAM_DARK, 0.75).put((m < 0) * (m > -0.018) * sm(0.42, 0.47, lab), CREAM_DARK, 0.6)
    p.put(gauss(m - 0.0205, 0.0022), CREAM_DARK, 0.5)
    under = c < -0.1
    p.put(under * sm(-0.020, -0.026, m) * belly(y * 40)[0], CREAM_DARK, 0.5)
    # The tear-mark under the eye, the shadow round it, a streak back from it.
    dy = y - EYE[1]
    p.put(gauss(np.linalg.norm(xyz(ax, y, z) - EYE, axis=-1), 0.030), 0x3a2416, 0.80)
    p.put(sm(0.0, 0.010, m) * (z < EYE[2]) * gauss(dy - 0.012 - 0.35 * (EYE[2] - z), 0.0085), BAND, 0.85)
    p.put((dy > 0) * sm(0.10, 0.06, dy) * gauss(z - EYE[2] + 0.004 + 0.12 * dy, 0.0075) * (c < 0.75), BAND, 0.85)
    p.put((y < 0.012) * gauss(m, 0.0024), 0x24110e, 0.95)
    # Small nostrils.
    n = np.hypot((ax - 0.036) / 0.0055, (z - 1.7325) / 0.0036)
    front = y < -0.17
    p.put(front * sm(2.2, 1.0, n), SAND_DARK, 0.7).put(front * sm(1.1, 0.7, n), 0x1c100c)
    return p.c


add('head', head_at, [0, 0.10, 0.18, 0.225, 0.265, 0.30, 0.335, 0.375, 0.42, 0.46, 0.5, 0.54, 0.58, 0.625, 0.665, 0.70, 0.735, 0.775, 0.82, 0.90, 1.0], [0, 0.14, 0.28, 0.40, 0.50, 0.58, 0.66, 0.75, 0.84, 0.91, 0.965, 1.0], (380, 330), paint_head, head_only, ao=0.35, bump=0.7)

LOOK = np.array([0.66, -0.74, 0.06])
LOOK = LOOK / np.linalg.norm(LOOK)
ACROSS = np.cross(LOOK, [0, 0, 1.0]) / np.linalg.norm(np.cross(LOOK, [0, 0, 1.0]))
RISE = np.cross(ACROSS, LOOK)


def eye(u, v, fine):
    a, b = (u * 2 - 1) * 1.5, (v * 2 - 1) * 1.5
    n = a[..., None] * ACROSS + b[..., None] * RISE + LOOK
    return EYE + ER * n / np.linalg.norm(n, axis=-1, keepdims=True)


def paint_eye(u, v, P, N):
    q = (P - EYE) / ER
    # The slit turned toward the front, so that it looks at whoever faces it.
    x, z = q @ ACROSS, q @ RISE
    r = np.hypot(x, z)
    p = Paint(u.shape, 0x2aa862)
    p.put(sm(0.70, 0.15, r), 0xc9e86a, 0.95).put(sm(0.1, 0.9, noise2(np.arctan2(z, x) * 7, r * 1.5)), 0x0f6a42, 0.35)
    p.put(sm(0.74, 0.90, r), 0x07261a, 0.97)
    p.put(np.abs(x) < 0.17 * np.sqrt(np.clip(1 - (z / 0.80) ** 2, 0, 1)), 0x060706)
    return p.put(np.hypot(x + 0.28, z - 0.32) < 0.15, 0xffffff).c


add('eye', eye, 5, 4, (80, 80), paint_eye, head_only, closed=False, mirror=True, ao=0.0, bump=0, axis=lambda P: EYE)


def paint_brow(u, v, P, N):
    """The great scale over the eye, of a piece with the crown."""
    p = Paint(u.shape, 0xb78746)
    p.put(sm(0.4, 1.0, N[..., 2]), SAND_LIGHT, 0.22).put(sm(0.3, 1.1, fbm(P, 30)), SAND_DARK, 0.35)
    return p.put(sm(0.05, -0.35, N[..., 2]), 0x3a2416, 0.90).put(sm(0.16, 0.06, v) + sm(0.84, 0.94, v), SAND_DARK, 0.5).c


add('brow', tube([(0.032, -0.176, 1.749), (0.041, -0.150, 1.7685), (0.054, -0.118, 1.7815), (0.066, -0.080, 1.784), (0.070, -0.030, 1.772)],
                 [(0.006, 0.003), (0.020, 0.0075), (0.0305, 0.0085), (0.027, 0.0080), (0.008, 0.003)], (0.52, -0.05, 0.85)), 8, 6, (70, 100), paint_brow, head_only, mirror=True, ao=0.3)
add('lid', tube([(0.053, -0.146, 1.746), (0.070, -0.134, 1.7315), (0.083, -0.112, 1.730), (0.085, -0.090, 1.746)], [(0.003, 0.003), (0.0065, 0.0060), (0.0065, 0.0060), (0.003, 0.003)], (0, 0, 1)), 5, 4, (30, 60),
    lambda u, v, P, N: Paint(u.shape, 0x8a5e2e).put(sm(0.2, 0.9, N[..., 2]), 0x2a1810, 0.8).put(sm(0.0, -0.7, N[..., 2]), SAND, 0.5).c, head_only, mirror=True, ao=0.3)
add('fang', tube([(0.0375, -0.187, 1.703), (0.0405, -0.193, 1.687), (0.0390, -0.189, 1.664)], [(0.0056, 0.0056), (0.0040, 0.0045), (0.0008, 0.0008)], (0, 1, 0)), 5, 3, (20, 34),
    lambda u, v, P, N: Paint(u.shape, 0xf4ecd2).put(sm(0.35, 0.0, v), 0xa88654, 0.7).c, head_only, mirror=True, ao=0.2)
TONGUE = lambda u, v, P, N: Paint(u.shape, 0x8c2434).put(sm(0.4, 1.0, v), 0x3c0f1c, 0.8).c
add('tongue', tube([(0.0, -0.205, 1.699), (0.0015, -0.232, 1.7005), (0.004, -0.254, 1.698), (0.013, -0.274, 1.690), (0.024, -0.288, 1.694)], [(0.0050, 0.0028), (0.0045, 0.0026), (0.0038, 0.0024), (0.0028, 0.0020), (0.0005, 0.0005)], (0, 0, 1)),
    4, 5, (16, 50), TONGUE, head_only, mirror=True, ao=0.2)

# ================================================================ the tail: long and slender, an S held clear of the ground
TAIL = [(0, 0.030, 0.985), (0.000, 0.215, 0.925), (0.070, 0.365, 0.795), (0.230, 0.475, 0.680), (0.420, 0.590, 0.645), (0.520, 0.740, 0.715), (0.440, 0.850, 0.840), (0.310, 0.920, 0.950), (0.330, 0.985, 1.080), (0.470, 1.020, 1.130)]
TAIL_R = [(0.058, 0.056), (0.058, 0.057), (0.054, 0.053), (0.048, 0.047), (0.042, 0.042), (0.035, 0.035), (0.029, 0.029), (0.021, 0.021), (0.012, 0.012), (0.001, 0.001)]
under_tail = lambda u: sm(0.33, 0.39, np.abs(((u - 0.25 + 0.5) % 1) - 0.5))
tail_cells = lambda u, v: lozenges(u * 12, v * 62)


def tail_relief(u, v, fine):
    if not fine:
        return 0.0
    e, c, _ = tail_cells(u, v)
    e2, c2 = belly(v * 62)
    k = under_tail(u)
    return ((1 - k) * (0.003 * c - 0.0025 * e) + k * (0.003 * c2 - 0.002 * e2)) * sm(1.0, 0.8, v)


def paint_tail(u, v, P, N):
    p = paint_scales(P, tail_cells(u, v))
    p.put(under_tail(u), paint_plates(P, belly(v * 62)).c, 0.95)
    # Dark bands edged in cream, closer together toward the tip.
    s = 11.0 * v ** 1.15
    b = np.abs(s % 1 - 0.5) + 0.03 * noise(P, 40)
    on = v > 0.10
    _, c, _ = tail_cells(u, v)
    p.put(on * sm(0.30, 0.275, b), CREAM, 0.85).put(on * sm(0.225, 0.205, b), BAND, 0.95).put(on * sm(0.225, 0.205, b) * c, BAND_LIGHT, 0.35)
    return p.put(sm(0.955, 0.97, v), BAND, 0.95).c


add('tail', limb(TAIL, TAIL_R, (0, 0.3, 1), tail_relief), 9, 22, (230, 620), paint_tail, bc.rigid('hips'), ao=0.7)

result = M.finish()
