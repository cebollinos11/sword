"""
Generates the Hamster Body, "the Ronin": a tiny and utterly solemn samurai with cheeks full of seeds, under a wide kabuto with
great golden horns, behind square laced shoulder plates, in a surcoat and very wide hakama.

    python art/build_hamster.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py. He is drawn at Size 0.7 in the Delver, so his
details are bold.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('hamster')
add = M.add

# ---- colours (sRGB)
FUR, FUR_DARK, FUR_LIGHT = 0xc9853a, 0x7d4a1f, 0xecb969
CREAM, CREAM_DARK, CREAM_LIGHT = 0xe6d2a8, 0xb08c5e, 0xfaf0d6
PINK, PINK_DARK = 0xd0887c, 0x8d4a45
LACQUER, LACQUER_DARK, LACQUER_LIGHT = 0x2c3049, 0x141520, 0x68739b
GOLD, GOLD_LIGHT, GOLD_DARK = 0xc99a3c, 0xf6dc8c, 0x6b4a1a
SILK = 0xd9c69a
STRAW = 0xbd9f62
head_only = bc.rigid('head')
INSIDE = lambda P: P * np.array([0.0, 0.0, 1.0])


def at(p):
    """The weights of the cloth at `p`, for something hung there that must not bend."""
    w = robe_weights(Vector(p))
    return lambda q: w


# ================================================================ materials of his own


def tufts(a, b, seed=0.0):
    """
    Short fur lying in overlapping tufts: `a` counts them across, `b` the rows the way the hairs lie. Returns (0 at a tuft's root to 1 at
    its tip, how thick it is there, the single hairs -1..1).
    """
    q = b + 0.35 * noise2(a * 0.45, b * 0.5, seed + 6)
    along, thick = np.zeros(a.shape), np.zeros(a.shape)
    for back in (0, 1):  # the row that starts here, then the end of the one above, over it
        i = np.floor(q) - back
        x = a + 0.5 * (i % 2) + 0.35 * noise2(a * 0.6, i * 3.7, seed + 7)
        c = np.floor(x)
        rnd = np.modf(np.abs(np.sin(c * 127.1 + i * 311.7 + seed) * 43758.5))[0]
        dx = np.abs((x - c) * 2 - 1)
        length = (0.72 + 0.26 * rnd) * (1 - 0.42 * dx ** 1.5) + 0.14 * noise2(a * 7, q * 0.8, seed + 8)
        k = (q - i) / 1.75 / np.maximum(length, 0.2)
        on = sm(1.05, 0.88, k) if back else 1.0
        along = along * (1 - on) + np.clip(k, 0, 1) * on
        thick = thick * (1 - on) + (1 - 0.6 * dx ** 2) * sm(0.0, 0.4, k) * sm(1.1, 0.8, k) * on
    hairs = 0.6 * noise2(a * 4, b * 0.9, seed + 1) + 0.6 * noise2(a * 9, b * 1.3, seed + 2)
    return along, thick, hairs


def coat_of(a, b, P, pale=0.0, seed=0.0, depth=1.0):
    """A Paint of golden fur, cream where `pale` is 1."""
    k, _, hairs = tufts(a, b, seed)
    k = k + 0.34 * hairs
    out = []
    for mid, dark, light in ((FUR, FUR_DARK, FUR_LIGHT), (CREAM, CREAM_DARK, CREAM_LIGHT)):
        p = Paint(a.shape, mid)
        p.put(sm(0.42, 0.05, k), dark, (0.50 if mid == FUR else 0.34) * depth).put(sm(0.55, 0.95, k), light, 0.62 * depth)
        out.append(p.c)
    pale = np.clip(np.asarray(pale, float), 0, 1)[..., None]
    p = Paint(a.shape, 0)
    p.c = out[0] * (1 - pale) + out[1] * pale
    return p.mul((1 + 0.24 * hairs * depth) * (1 + 0.06 * noise(P, 14)))


def lacquer(p, P, N, shine=1.0):
    """Black-blue lacquer: a soft broad gleam from above, chips and fine scratches."""
    up = N[..., 2] + 0.10 * noise(P, 18)
    p.put(sm(0.10, 0.75, up), LACQUER_LIGHT, 0.30 * shine)
    p.put(sm(0.0, -0.8, up), LACQUER_DARK, 0.45)
    p.mul(1 + 0.05 * noise(P, 30) + 0.04 * noise(P, 160))
    return p.put(sm(0.98, 1.10, 0.7 * noise(P, 46) + 0.5 * noise(P, 150)), 0x8c7a62, 0.55)


def gold(shape, P, N, rust=0.0):
    return metal(Paint(shape, GOLD), P, N, 1.0, rust, 0.6)


def lames(p, a, b, P, N, cord=SILK):
    """Rows of small lacquered plates laced together: `a` counts the plates, `b` the rows (rising the way they overlap: 1 is a lower edge)."""
    f = b - np.floor(b)
    x = (a - np.floor(a)) * 2 - 1
    lacquer(p, P, N)
    p.put(sm(0.45, 0.80, f), LACQUER_LIGHT, 0.26)
    p.put((np.abs(x) > 0.86) & (f > 0.10), LACQUER_DARK, 0.75)
    p.put(sm(0.90, 0.97, f), 0x0f0f18, 0.85)
    p.put(sm(0.20, 0.0, f), 0x0f0f18, 0.70)
    lace = (np.abs(np.abs(x) - 0.34) < 0.17) & (f > 0.10) & (f < 0.66)
    p.put((np.abs(np.abs(x) - 0.34) < 0.27) & (f < 0.71), 0x14141f, 0.8)
    p.put(lace, cord)
    p.put(lace & (np.abs((f * 7) % 1 - 0.5) < 0.16), 0x7b6338, 0.8)
    return p


def uroko(s, t):
    """A band of dragon-scale triangles, the trim of all he wears (`s` counts them, `t` runs 0..1 across). A mask."""
    x = np.abs((s - np.floor(s)) * 2 - 1)
    return (x < 1 - np.clip(t, 0, 1)) & (t > 0.04) & (t < 0.94)


def stepped(v, n):
    """Which of `n` overlapping plates `v` is on, and how far down it."""
    i = np.minimum(np.floor(v * n), n - 1)
    return i, v * n - i


STEP = lambda n: sorted([k / n for k in range(n + 1)] + [(k - 0.10) / n for k in range(1, n)])


def braid(p, s, base=SILK, dark=0x7b6338, light=0xfff4d2):
    """Twisted cord; `s` is the phase of the twist."""
    w = np.sin(s)
    p.put(1.0, base).put(sm(0.0, -0.9, w), dark, 0.85).put(sm(0.5, 1.0, w), light, 0.6)
    return p


def mon(p, x, z, r, ink, ground):
    """His crest: three sunflower seeds in a ring. `x`, `z` metres from its middle."""
    d = np.hypot(x, z) / r
    p.put(d < 1.0, ground)
    p.put(np.abs(d - 0.93) < 0.07, ink)
    for k in range(3):
        a = 2 * PI * k / 3
        out, side = (x * math.sin(a) + z * math.cos(a)) / r, (x * math.cos(a) - z * math.sin(a)) / r
        q = (out - 0.08) / 0.70
        w = 0.27 * np.sqrt(np.clip(q, 0, 1)) * np.sqrt(np.clip(1 - q, 0, 1)) * 2 * (0.65 + 0.5 * q)
        seed = (q > 0) & (q < 1) & (np.abs(side) < w)
        p.put(seed, ink)
        p.put(seed & (np.abs(np.abs(side) - 0.10) < 0.035) & (q > 0.2) & (q < 0.86), ground)
    return p


# ================================================================ the cuirass, with its skirt of plates
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.79, 0.306, 0.276, -0.014), (0.88, 0.284, 0.260, -0.014), (0.98, 0.262, 0.236, -0.014), (1.10, 0.262, 0.232, -0.014), (1.22, 0.246, 0.214, -0.008),
    (1.36, 0.212, 0.168, 0.0), (1.45, 0.172, 0.132, 0.0), (1.50, 0.128, 0.104, 0.0), (1.56, 0.085, 0.080, 0.0)])
TRUNK_Z = np.array([0.83, 0.89, 0.965, 1.05, 1.14, 1.24, 1.34, 1.42, 1.48, 1.56])


def trunk(u, v, fine):
    z = 0.83 + v * 0.73
    t = turn(u)
    t = t - 0.55 * np.sin(t)
    rx, ry, y0 = TRUNK(z)
    d = 0.0
    if fine:
        row = (1.36 - z) / 0.062
        f = row - np.floor(row)
        d = 0.006 * f * (z < 1.36) + 0.007 * gauss(z - 1.372, 0.010)
        x = np.abs(((t / 0.62 + 0.5) % 1) - 0.5)
        d = d - 0.008 * sm(0.44, 0.49, x) * (z < 0.96)
    return ring(t, rx + d, ry + d, y0, z)


def paint_trunk(u, v, P, N):
    z = P[..., 2]
    t = turn(u)
    t = t - 0.55 * np.sin(t)
    p = lames(Paint(u.shape, LACQUER), t * 0.25 / 0.046, (1.36 - z) / 0.062, P, N)
    # The breastplate: plain, with a gilt rim; fur at the throat.
    plain = lacquer(Paint(u.shape, LACQUER), P, N, 1.4).c
    p.put(z > 1.352, plain)
    p.put(np.abs(z - 1.366) < 0.009, gold(u.shape, P, N).c)
    p.put(z > 1.440, gold(u.shape, P, N).c)
    p.put(np.abs(z - 1.440) < 0.003, GOLD_DARK)
    p.put(z > 1.462, coat_of(t * 6, (1.60 - z) / 0.022, P, 1.0).c)
    # The skirt: hung plates, a gilt edge below.
    x = np.abs(((t / 0.62 + 0.5) % 1) - 0.5)
    p.put((x > 0.455) & (z < 0.965), 0x0d0d14, 0.95)
    p.put((z < 0.853) & (x < 0.455), gold(u.shape, P, N).c)
    return p.put(np.abs(z - 0.853) < 0.003, 0x0d0d14).c


add('trunk', trunk, 18, (TRUNK_Z - 0.83) / 0.73, (330, 270), paint_trunk, lambda p: bc.drape_weights(p, amount=0.62) if p.z < 1.10 else bc.trunk_weights(p))

# ================================================================ hakama (Team colour)
HAKAMA = tube([(0.098, -0.004, 1.00), (0.110, -0.004, 0.84), (0.148, 0.0, 0.60), (0.176, 0.006, 0.36), (0.192, 0.010, 0.175)],
              [(0.110, 0.160), (0.130, 0.178), (0.147, 0.194), (0.158, 0.222), (0.170, 0.240)], (0, -1, 0), sup=2.3)
PLEATS = 9


def hakama_d(u, v, P, fine):
    k = sm(0.05, 0.6, v)
    w = np.cos(u * 2 * PI * PLEATS)
    d = 0.012 * k * (w if not fine else np.sign(w) * np.abs(w) ** 0.6)
    if fine:
        d = d + 0.006 * noise2(u * 14, v * 3, 4) * k + 0.003 * noise2(u * 9 + v * 9, v * 16, 6)
        d = d + 0.005 * (np.abs(P[..., 2] - 0.255) < 0.006)
    return d


def paint_hakama(u, v, P, N):
    z = P[..., 2]
    p = Paint(u.shape, 0xcccccc)
    cloth(p, P, 0.08)
    w = np.cos(u * 2 * PI * PLEATS)
    k = sm(0.03, 0.4, v)
    p.put(sm(-0.2, -1.0, w) * k, 0x6a6a6a, 0.55)
    p.put(sm(0.55, 0.95, w) * k, 0xe2e2e2, 0.40)
    # Laced down the outer side.
    s = P[..., 1] + 0.0
    outer = P[..., 0] > 0.13
    zz = z / 0.052
    f = zz - np.floor(zz)
    on = outer & (z > 0.33) & (z < 0.80)
    p.put(on & (np.abs(s) < 0.032), 0x4e4e4e)
    p.put(on & (np.abs(np.abs(s) - 0.036) < 0.007), 0xf0f0f0, 0.9)
    p.put(on & ((np.abs(s - (f - 0.5) * 0.062) < 0.0085) | (np.abs(s + (f - 0.5) * 0.062) < 0.0085)), TEAM_LIGHT)
    # The hem: his trim, a bound edge, mud.
    p.put((z < 0.262), 0x646464)
    p.put((z < 0.258) & uroko(u * 26, (z - 0.196) / 0.062), TEAM_LIGHT)
    p.put(z < 0.192, 0xd0d0d0)
    p.put(sm(0.4, 1.1, fbm(P + 4, 10)), 0x7d7263, 0.30)
    return dirt(p, P, 0.40, 0x5a4a3a, 0.55).c


add('hakama', displaced(HAKAMA, hakama_d), 18, [0, 0.18, 0.42, 0.70, 1.0], (330, 270), paint_hakama, lambda p: bc.drape_weights(p, shins=0.85), mirror=True, team=True)

# ================================================================ the surcoat (Team colour): sleeveless, open in front
COAT = profile([(0.68, 0.424, 0.390, 0.050, 1.16), (0.84, 0.350, 0.322, 0.024, 1.00), (1.00, 0.296, 0.268, 0.004, 0.86), (1.12, 0.292, 0.260, 0.0, 0.80),
                (1.32, 0.268, 0.214, 0.006, 0.76), (1.45, 0.250, 0.164, 0.006, 0.66), (1.505, 0.180, 0.130, 0.010, 0.60), (1.535, 0.128, 0.108, 0.012, 0.58)])
COAT_Z = np.array([1.535, 1.50, 1.44, 1.32, 1.17, 1.02, 0.91, 0.79, 0.68])
C1, CH = 1.535, 0.855


def coat_fold(t, z):
    return np.cos(9 * t + 0.6 * np.sin(z * 5))


def coat_at(t, z, off=0.0, fine=False):
    rx, ry, y0, _ = COAT(z)
    skirt = sm(1.02, 0.72, z)
    d = off + 0.018 * skirt * coat_fold(t, z)
    if fine:
        d = d + 0.007 * skirt * noise2(t * 6, z * 3, 11) + 0.005 * noise2(t * 3 + z * 7, z * 9, 5) * sm(0.96, 1.1, z) + 0.004 * noise2(t * 7 - z * 12, z * 5, 8)
        d = d + 0.006 * np.cos(26 * t) * gauss(z - 1.045, 0.05)  # gathered by the rope
    return ring(t, rx + d, ry + d, y0, z)


def coat(u, v, fine):
    z = C1 - v * CH
    gap = COAT(z)[3]
    return coat_at(gap + u * (2 * PI - 2 * gap), z, 0.0, fine)


def paint_coat(u, v, P, N):
    z = C1 - v * CH
    rx, ry, _, gap = COAT(z)
    t = gap + u * (2 * PI - 2 * gap)
    edge = np.minimum(u, 1 - u) * (2 * PI - 2 * gap) * (rx + ry) / 2
    p = Paint(u.shape, 0xd4d4d4)
    cloth(p, P, 0.07)
    p.mul(1 - 0.34 * sm(1.0, 0.72, z) * sm(0.2, -1.0, coat_fold(t, z)))
    p.put(sm(0.4, 1.1, fbm(P + 9, 9)), 0x8d8478, 0.30)
    # The mid seam, and his crest between the shoulders.
    back = np.cos(t) < 0
    p.put(back & (np.abs(t - PI) * rx < 0.0035), 0x5a5a5a, 0.8)
    mon(p, np.where(back, P[..., 0], 9.0), z - 1.275, 0.115, TEAM_LIGHT, 0x4c4c4c)
    # The band down each front edge and round the hem.
    hem = z - 0.68
    e = np.minimum(edge, hem)
    along = np.where(edge < hem, z / 0.040, t * 9)
    p.put(e < 0.066, 0x585858)
    p.put(uroko(along, (e - 0.012) / 0.046), TEAM_LIGHT)
    p.put(e < 0.010, 0xe6e6e6)
    p.put(np.abs(e - 0.072) < 0.0035, 0xf4f4f4)
    p.put(sm(0.020, 0.012, 1.535 - z), 0x585858)
    p.put((noise(P + 2, 20) > 1.02) & (z < 0.9), 0x2c2724, 0.85)
    return p.put(sm(0.82, 0.68, z + 0.10 * noise(P, 12)), 0x5a4a3a, 0.35).c


add('coat', coat, 22, (C1 - COAT_Z) / CH, (500, 330), paint_coat, robe_weights, closed=False, team=True, axis=INSIDE)

# ---- the cord that ties the surcoat across his chest


def chest(x, z, off):
    rx, ry, y0 = TRUNK(np.array(z))
    t = math.asin(max(-1, min(1, x / float(rx))))
    return (x, float(y0 - (ry + off) * math.cos(t)), z)


def silk(n):
    return lambda u, v, P, N: braid(Paint(u.shape, SILK), u * 2 * PI + v * n).mul(1 + 0.08 * noise(P, 150)).c


add('himo', tube([(-0.186, -0.156, 1.300), chest(-0.10, 1.262, 0.022), chest(0, 1.240, 0.026), chest(0.10, 1.262, 0.022), (0.186, -0.156, 1.300)], [(0.013, 0.013)] * 5, (0, 0, 1)),
    5, 6, (26, 130), silk(60), bc.rigid('spine'), ao=0.5)
KN = np.array(chest(0, 1.238, 0.036))
for s, n in ((1, 'L'), (-1, 'R')):
    add(f'bow{n}', tube([KN, KN + [s * 0.040, -0.010, 0.022], KN + [s * 0.074, 0.002, 0.004], KN + [s * 0.044, -0.004, -0.018], KN], [(0.010, 0.010)] * 5, (0, -1, 0.2)), 4, 6, (20, 70), silk(36), bc.rigid('spine'), ao=0.4)
    add(f'fall{n}', tube([KN, KN + [s * 0.016, -0.012, -0.05], KN + [s * 0.024, -0.022, -0.090], KN + [s * 0.026, -0.024, -0.145]], [(0.009, 0.009), (0.009, 0.009), (0.016, 0.014), (0.021, 0.014)], (0, -1, 0)),
        5, [0, 0.35, 0.62, 1.0], (24, 60), lambda u, v, P, N: Paint(u.shape, 0).put(1.0, silk(24)(u, v, P, N)).put(v > 0.62, hair(u.shape, u, v, SILK, 0x7b6338, 0xfff4d2, 14).c).put(np.abs(v - 0.61) < 0.05, 0x5e2c22).c, bc.rigid('spine'), ao=0.4)
add('himo_knot', slab(KN, (0.018, 0.016, 0.017), 2.4), 6, SLAB_V, (24, 22), lambda u, v, P, N: silk(10)(u, v, P, N), bc.rigid('spine'), ao=0.4)

# ================================================================ the rope about his waist


def rope_paint(u, v, P, N, n):
    p = braid(Paint(u.shape, STRAW), u * 2 * PI + v * n, STRAW, 0x5e4820, 0xeed79c)
    return p.mul(1 + 0.12 * noise(P, 170) + 0.10 * np.sin(u * 40 + v * n * 4)).c


RT = np.linspace(-PI, PI, 25)
BELT = []
for t in RT:
    z = 1.035 - 0.030 * math.cos(t)
    rx, ry, y0, gap = (float(q) for q in COAT(np.array(z)))
    BELT.append((math.sin(t) * (rx + 0.016), y0 - 0.004 - math.cos(t) * (ry + 0.010 + 0.006 * math.cos(t)), z))
BELT[-1] = BELT[0]
add('rope', tube(BELT, [(0.0260, 0.0260)] * 25, (0, 0, 1)), 5, 22, (60, 520), lambda u, v, P, N: rope_paint(u, v, P, N, 210), robe_weights)
RK = np.array([0.052, BELT[12][1] - 0.022, 1.004])
add('rope_knot', slab(RK, (0.050, 0.034, 0.042), 2.5), 8, SLAB_V, (70, 56), lambda u, v, P, N: rope_paint(u, v * 0.2, P, N, 40), at(RK))


def paint_tassel(u, v, P, N):
    p = Paint(u.shape, 0)
    p.put(1.0, rope_paint(u, v, P, N, 40))
    p.put(v > 0.56, hair(u.shape, u, v, STRAW, 0x5e4820, 0xf2dea8, 16).c)
    return p.put(np.abs(v - 0.55) < 0.045, 0x5e2c22).put(np.abs(v - 0.55) < 0.012, 0xa85a3c).c


for i, (dx, l) in enumerate(((0.030, 0.250), (-0.042, 0.170))):
    q = RK + [0, 0.004, -0.01]
    add(f'tassel{i}', tube([q, q + [dx, -0.030, -0.06], q + [dx * 1.2, -0.034, -l * 0.55], q + [dx * 1.3, -0.036, -l * 0.78], q + [dx * 1.3, -0.034, -l]],
                           [(0.017, 0.017), (0.017, 0.017), (0.018, 0.018), (0.034, 0.028), (0.040, 0.030)], (0, -1, 0)), 7, [0, 0.28, 0.54, 0.75, 1.0], (52, 110), paint_tassel, at(RK), ao=0.6)

# ---- a bag of seeds on his right hip, one seed left on its cord
BT = -1.02
bz = 0.895
_r = COAT(np.array(bz))
bc_ = np.array(ring(np.array(BT), _r[0] + 0.052, _r[1] + 0.052, _r[2], np.array(bz)))
BAG = profile([(0, -0.098, 0.003), (0.10, -0.092, 0.050), (0.32, -0.050, 0.078), (0.55, 0.008, 0.070), (0.74, 0.048, 0.030), (0.84, 0.062, 0.024), (1.0, 0.098, 0.046)])


def bag(u, v, fine):
    z, r = BAG(v)
    t = turn(u)
    r = r * (1 + 0.07 * np.sin(2 * t + 1))
    if fine:
        r = r + 0.005 * np.cos(12 * t) * sm(0.4, 0.8, v) + 0.004 * noise2(t * 3, z * 40, 2)
    return bc_ + xyz(r * np.sin(t), -0.9 * r * np.cos(t), z)


def paint_bag(u, v, P, N):
    p = Paint(u.shape, 0x8a6a44)
    p.mul(1 + 0.12 * np.sign(np.sin(u * 230)) * np.sign(np.sin(v * 150)) + 0.14 * noise(P, 34))
    p.put(sm(0.2, 1.0, fbm(P, 18)), 0x4e3820, 0.5)
    x = (P[..., 0] - bc_[0]) * math.cos(BT) + (P[..., 1] - bc_[1]) * math.sin(BT)
    out = (P[..., 0] - bc_[0]) * math.sin(BT) - (P[..., 1] - bc_[1]) * math.cos(BT)
    mon(p, np.where(out > 0, x, 9.0), P[..., 2] - bc_[2] + 0.030, 0.042, 0x33251a, 0xcdb27a)
    return p.put(np.abs(v - 0.80) < 0.045, SILK).put(np.abs(np.abs(v - 0.80) - 0.05) < 0.012, 0x2a1c10).put(v > 0.97, 0xc7a873, 0.7).c


add('bag', bag, 10, [0, 0.10, 0.32, 0.55, 0.74, 0.84, 1.0], (130, 100), paint_bag, at(bc_ * [0.9, 0.9, 1.0]))

# ================================================================ legs, paws and straw sandals


def paint_shin(u, v, P, N):
    p = coat_of(u * 11, (0.40 - P[..., 2]) / 0.022, P, 0.0, 3)
    for zc in (0.120, 0.165):
        q = P[..., 2] - zc - 0.012 * np.sin(u * 2 * PI + zc * 90)
        p.put(np.abs(q) < 0.013, 0x4b371a)
        p.put(np.abs(q) < 0.0095, rope_paint(q * 40, u, P, N, 60))
    return dirt(p, P, 0.14, 0x40331f, 0.6).c


add('leg', tube([(0.1, 0, 0.40), (0.1, 0.008, 0.25), (0.1, 0.006, 0.13), (0.1, 0.004, 0.035)], [(0.058, 0.062), (0.060, 0.066), (0.050, 0.056), (0.046, 0.054)], (0, -1, 0)), 8, [0, 0.42, 0.75, 1.0], (110, 120), paint_shin, bc.leg_weights, mirror=True)
FOOT = profile([  # v from the heel: y, half width, top, x
    (0.0, 0.078, 0.002, 0.034, 0.100), (0.09, 0.070, 0.038, 0.066, 0.100), (0.34, 0.018, 0.048, 0.100, 0.101), (0.64, -0.066, 0.062, 0.078, 0.106),
    (0.88, -0.135, 0.070, 0.054, 0.112), (1.0, -0.160, 0.002, 0.034, 0.112)])


def foot(u, v, fine):
    y, w, top, x = FOOT(v)
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    q = np.sign(s) * np.abs(s) ** np.where(s < 0, 0.45, 0.9)
    d = 0.003 * tufts(u * 12, v * 9, 3)[1] if fine else 0.0
    lo = 0.018
    return xyz(x + (w + d) * np.sign(c) * np.abs(c) ** 0.8, y, np.maximum((top + lo) / 2 + ((top - lo) / 2 + d) * q, lo))


def paint_foot(u, v, P, N):
    p = coat_of(u * 14, v * 11, P, sm(0.55, 0.85, v) * 0.7, 3)
    p.put(sm(0.032, 0.020, P[..., 2]), 0x40301c, 0.7)
    return dirt(p, P, 0.05, 0x40331f, 0.5).c


add('foot', foot, 9, [0, 0.09, 0.36, 0.66, 0.90, 1.0], (120, 100), paint_foot, bc.foot_weights, mirror=True)


def paint_toe(u, v, P, N):
    p = skin(Paint(u.shape, PINK), P).put(sm(0.35, 0.0, v), PINK_DARK, 0.5)
    p.put(np.abs(v - 0.55) < 0.02, PINK_DARK, 0.5)
    return p.put(sm(0.80, 0.86, v), 0xe9d9b4).put(sm(0.030, 0.018, P[..., 2]), 0x5a3a2c, 0.5).c


for i, (x0, x1, y1, r) in enumerate([(0.068, 0.052, -0.226, 0.0225), (0.112, 0.116, -0.246, 0.0230), (0.156, 0.180, -0.222, 0.0205)]):
    m = lambda k: (x0 + (x1 - x0) * k, -0.110 + (y1 + 0.110) * k)
    add(f'toe{i}', tube([(*m(0), 0.036), (*m(0.45), 0.042), (*m(0.78), 0.036), (*m(1.0), 0.022)], [(r * 0.9, r * 0.9), (r * 1.1, r * 1.05), (r * 0.9, r * 0.85), (0.001, 0.001)], (0, 0, 1)),
        5, 4, (40, 54), paint_toe, bc.foot_weights, mirror=True)


def sandal(u, v, fine):
    a = u * 2 * PI
    c, s = np.cos(a), np.sin(a)
    y = -0.076 + 0.180 * s
    x = 0.108 + (0.074 - 0.014 * s) * np.sign(c) * np.abs(c) ** 0.75
    k = np.interp(v, [0, 0.30, 0.70, 1.0], [1.0, 1.04, 1.03, 0.0])
    z = np.interp(v, [0, 0.30, 0.70, 1.0], [0.001, 0.006, 0.027, 0.028])
    if fine:
        z = z + 0.002 * np.cos(y * 420) * (v > 0.6)
    return xyz(0.108 + (x - 0.108) * k, -0.076 + (y + 0.076) * k, z)


def paint_sandal(u, v, P, N):
    p = rope_paint(P[..., 1] * 7 + 0.3 * np.sin(P[..., 0] * 160), P[..., 0] * 3, P, N, 60)
    p = Paint(u.shape, 0).put(1.0, p)
    p.put((v < 0.72) & (np.abs((u * 46 + v) % 1 - 0.5) < 0.14), 0x5e4820, 0.8)
    return dirt(p, P, 0.02, 0x40331f, 0.6).c


add('sandal', sandal, 12, [0, 0.30, 0.70, 1.0], (130, 70), paint_sandal, bc.foot_weights, mirror=True)
add('strap', tube([(0.040, -0.030, 0.026), (0.066, -0.052, 0.080), (0.106, -0.076, 0.090), (0.150, -0.056, 0.076), (0.172, -0.030, 0.026)], [(0.0125, 0.0105)] * 5, (0, -1, 0)), 4, 6, (24, 80),
    lambda u, v, P, N: rope_paint(u, v, P, N, 50), bc.foot_weights, mirror=True)

# ================================================================ furry arms, armoured sleeves, pink hands
ARM = tube([(0.12, 0.004, 1.470), (0.22, 0, 1.505), (0.36, 0, 1.518), (0.47, 0, 1.52), (0.56, 0, 1.52), (0.68, 0, 1.52), (0.79, 0, 1.524)],
           [(0.056, 0.060), (0.070, 0.070), (0.068, 0.066), (0.060, 0.058), (0.060, 0.056), (0.050, 0.046), (0.044, 0.040)], (0, 0, 1))


def arm(u, v, fine):
    P = ARM(u, v, fine)
    if fine:
        c = np.stack([P[..., 0], 0 * P[..., 0], 0 * P[..., 0] + 1.52], -1)
        n = P - c
        P = P + n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6) * (0.0026 * tufts(u * 21, v * 19, 5)[1])[..., None]
    return P


def paint_arm(u, v, P, N):
    p = coat_of(u * 21, v * 19, P, sm(-0.5, -1.0, N[..., 2]) * 0.8 + 0.6 * sm(0.72, 0.78, P[..., 0]), 5)
    return p.c


add('arm', arm, 9, [0.17, 0.36, 0.52, 0.66, 1.0], (170, 200), paint_arm, arm_weights, mirror=True)
SLEEVE = profile([  # x: half depth, top, bottom (from z 1.52): the surcoat's short sleeve, under the plates
    (0.12, 0.060, 0.010, -0.092), (0.19, 0.084, 0.056, -0.098), (0.27, 0.090, 0.068, -0.096), (0.36, 0.098, 0.068, -0.104), (0.375, 0.086, 0.058, -0.090)])


def sleeve(u, v, fine):
    x = 0.12 + v * 0.255
    hy, top, bot = SLEEVE(x)
    a = u * 2 * PI
    d = 0.006 * noise2(a * 2, x * 30, 31) + 0.004 * np.cos(x * 90 + 2 * np.sin(a)) if fine else 0.0
    return xyz(x, (hy + d) * np.cos(a), 1.52 + (top + bot) / 2 + ((top - bot) / 2 + d) * np.sin(a))


def paint_sleeve(u, v, P, N):
    x = P[..., 0]
    p = cloth(Paint(u.shape, 0xd4d4d4), P, 0.07)
    p.put(sm(0.4, 1.1, fbm(P + 9, 9)), 0x8d8478, 0.30)
    p.put(x > 0.310, 0x585858).put((x > 0.318) & uroko(u * 15, (0.358 - x) / 0.040), TEAM_LIGHT)
    return p.put(np.abs(x - 0.306) < 0.0035, 0xf4f4f4).put(x > 0.364, 0xe6e6e6).c


add('sleeve', sleeve, 10, [0, 0.28, 0.60, 0.94, 1.0], (170, 110), paint_sleeve, arm_weights, mirror=True, team=True)
KOTE = profile([  # v: x, half depth, half height
    (0.0, 0.515, 0.060, 0.062), (0.06, 0.512, 0.078, 0.080), (0.14, 0.520, 0.083, 0.086), (0.22, 0.534, 0.076, 0.078), (0.70, 0.680, 0.062, 0.062), (0.82, 0.714, 0.064, 0.064), (0.92, 0.728, 0.070, 0.070), (1.0, 0.724, 0.048, 0.046)])
SPLINTS = 7


def kote(u, v, fine):
    x, hy, hz = KOTE(v)
    a = u * 2 * PI
    d = 0.0
    if fine:
        q = np.abs(((u * SPLINTS) % 1) - 0.5)
        d = 0.007 * sm(0.40, 0.32, q) * sm(0.24, 0.29, v) * sm(0.78, 0.73, v)
    return xyz(x + 0.012 * np.sin(a) * sm(0.3, 0.0, v), (hy + d) * np.cos(a), 1.52 + (hz + d) * np.sin(a))


def paint_kote(u, v, P, N):
    q = np.abs(((u * SPLINTS) % 1) - 0.5)
    p = cloth(Paint(u.shape, 0x4a4238), P, 0.12)
    rings = np.abs(np.hypot((v * 26) % 1 - 0.5, (u * SPLINTS * 4) % 1 - 0.5) - 0.33) < 0.12
    p.put(rings, 0x8f8a84, 0.8)
    plate = (q < 0.36) & (v > 0.27) & (v < 0.755)
    p.put((q < 0.41) & (v > 0.25) & (v < 0.775), 0x12121c)
    p.put(plate, lacquer(Paint(u.shape, 0x4a5072), P, N, 1.5).c)
    p.put(plate & (np.abs(q - 0.32) < 0.03), LACQUER_LIGHT, 0.6)
    for vr in (0.31, 0.715):
        p.put(np.hypot(q * 0.75, (v - vr) * 5.5) < 0.10, GOLD_LIGHT)
    for lo, hi in ((0.03, 0.225), (0.80, 0.97)):
        p.put((v > lo) & (v < hi), gold(u.shape, P, N).c)
        p.put(np.minimum(np.abs(v - lo), np.abs(v - hi)) < 0.010, 0x3b260c, 0.9)
    p.put((v > 0.05) & (v < 0.21) & uroko(u * 13, (0.21 - v) / 0.16), 0x5a3a14, 0.75)
    return p.put(v > 0.975, 0x14100e).put(v < 0.03, 0x14100e).c


add('kote', kote, 12, [0, 0.06, 0.14, 0.23, 0.70, 0.92, 1.0], (240, 170), paint_kote, lambda p: {'forearm_L': 1}, mirror=True)


def paint_hand(u, v, P, N):
    ang = np.arctan2(P[..., 2] - GRIP[1], P[..., 0] - GRIP[0])
    p = skin(Paint(u.shape, PINK), P)
    p.put(np.minimum(np.abs(ang - 0.45), np.abs(ang + 0.70)) < 0.06, PINK_DARK, 0.55)
    p.put(gauss(ang - 0.85, 0.35), 0xeeb0a0, 0.55)
    p.put(sm(0.795, 0.765, P[..., 0]), coat_of(P[..., 1] * 60, P[..., 0] / 0.014, P, 0.4).c)
    return p.put((ang < -1.55) & (ang > -2.5) & (P[..., 0] > GRIP[0] - 0.05) & (P[..., 2] < 1.50), 0xe9d9b4, 0.8).c


M.hands(paint_hand, size=1.62, fingers=THREE_FINGERS, texels=1.25)

# ================================================================ sode: the great square shoulder plates
NS = 5


def sode(u, v, fine):
    """Five laced plates, from the shoulder (v 0) out and down along the hanging arm."""
    i, f = stepped(v, NS)
    a = u * 2 - 1
    half = 0.148 + 0.030 * v
    out = 0.172 + 0.300 * v
    y = a * half
    bow = 0.034 * (1 - a * a) - 0.030 * sm(0.80, 1.0, np.abs(a))
    lift = 0.016 * f + 0.004 * i
    if fine:
        lift = lift + 0.004 * gauss(np.abs(a) - 0.95, 0.03)
    return xyz(out, y + 0.066, 1.594 + 0.018 * v + bow + lift)


def paint_sode(u, v, P, N):
    a = np.abs(u * 2 - 1)
    p = lames(Paint(u.shape, LACQUER), u * 9, v * NS, P, N)
    g = gold(u.shape, P, N).c
    # The top board and the lowest plate are plain, with his triangles in gilt.
    top = v < 0.2
    p.put(top, lacquer(Paint(u.shape, LACQUER), P, N, 1.4).c)
    p.put((v > 0.045) & (v < 0.165) & uroko(u * 10, (0.165 - v) / 0.12), g)
    p.put(np.abs(v - 0.193) < 0.007, 0x0d0d14)
    p.put(v > 0.90, g)
    p.put(np.abs(v - 0.90) < 0.010, 0x0d0d14)
    p.put(a > 0.905, g)
    p.put(np.abs(a - 0.905) < 0.018, 0x0d0d14, 0.9)
    # A cut across it.
    return p.put(gauss(u - 0.62 - 0.35 * (v - 0.5), 0.008) * sm(0.26, 0.32, v) * sm(0.80, 0.72, v), 0x9c9489, 0.8).c


add('sode', sode, [0, 0.09, 0.3, 0.5, 0.7, 0.91, 1.0], STEP(NS), (230, 250), paint_sode, lambda p: {'upperArm_L': 0.9, 'spine': 0.1}, closed=False, mirror=True,
    axis=lambda P: np.stack([P[..., 0], P[..., 1] * 0 + 0.066, P[..., 2] * 0 + 1.45], -1))

# ================================================================ the head
HEAD = profile([  # z: half width, front, back, y of the middle
    (1.508, 0.003, 0.003, 0.003, -0.020), (1.514, 0.080, 0.074, 0.060, -0.016), (1.532, 0.146, 0.116, 0.095, -0.010), (1.565, 0.200, 0.144, 0.124, -0.004),
    (1.605, 0.216, 0.152, 0.142, 0.0), (1.645, 0.202, 0.148, 0.150, 0.0), (1.690, 0.176, 0.142, 0.152, 0.0), (1.740, 0.158, 0.134, 0.148, 0.0), (1.772, 0.120, 0.100, 0.112, 0.0),
    (1.785, 0.003, 0.003, 0.003, 0.0)])
HEAD_Z = np.array([1.508, 1.514, 1.532, 1.553, 1.573, 1.592, 1.610, 1.627, 1.643, 1.660, 1.680, 1.700, 1.722, 1.750, 1.785])
EYE_X, EYE_Z, EYE_Y, EYE_R = 0.080, 1.678, -0.108, 0.036
hv = lambda z: (np.asarray(z, float) - 1.508) / 0.277
hang_ = face_angle


def mouth_z(ax):
    """The line of his mouth: down at the corners."""
    return 1.602 - 0.9 * np.clip(ax - 0.012, 0, 1) - 5 * np.clip(ax - 0.012, 0, 1) ** 2


def hamster_head(u, v, fine):
    z = 1.508 + v * 0.277
    w, f, b, y0 = HEAD(z)
    t = hang_(u)
    c = np.cos(t)
    x, y = w * np.sin(t), y0 - np.where(c > 0, f, b) * c
    ax = np.abs(x)
    front = sm(0.0, 0.45, c)
    # The cheeks: two sacks of seeds, hung low.
    pouch = gauss(np.abs(t) - 1.06, 0.52) * gauss(z - 1.588, 0.050)
    grow = 1 + 0.27 * pouch
    d = 0.056 * gauss(ax, 0.052) * gauss(z - 1.624, 0.038)
    d = d + 0.012 * gauss(ax - 0.030, 0.026) * gauss(z - 1.612, 0.022)
    d = d + 0.012 * gauss(ax, 0.034) * gauss(z - 1.562, 0.020)
    d = d + 0.012 * gauss(z - 1.722 - 0.10 * (ax - 0.06), 0.014) * gauss(ax - 0.066, 0.05)
    d = d - 0.012 * gauss(ax - EYE_X, 0.036) * gauss(z - EYE_Z, 0.026)
    if fine:
        d = d - 0.006 * gauss(z - mouth_z(ax), 0.006) * sm(0.064, 0.052, ax) - 0.004 * gauss(ax, 0.004) * sm(1.60, 1.606, z) * sm(1.640, 1.630, z)
        d = d - 0.006 * gauss(np.abs(t) - 0.50 - 0.5 * (z - 1.60), 0.035) * gauss(z - 1.60, 0.036)
        d = d + 0.0016 * tufts(t * 16, (1.79 - z) / 0.024, 2)[1]
    d = d * front
    return xyz(x * grow * (1 + 0.5 * d / 0.2), y * grow - d, z)


def paint_head(u, v, P, N):
    x, z = P[..., 0], P[..., 2]
    ax = np.abs(x)
    t = hang_(u)
    at_ = np.abs(t)
    front = (np.cos(t) > 0.02).astype(float)
    ragged = 0.010 * noise2(t * 22, z * 40, 5)
    line = np.interp(at_, [0, 0.25, 0.45, 0.75, 1.1, 1.5, 1.9, 3.2], [1.668, 1.660, 1.640, 1.622, 1.600, 1.582, 1.560, 1.545])
    pale = sm(0.007, -0.007, z + ragged - line)
    p = coat_of(t * 16, (1.79 - z) / 0.024, P, pale, 2, 0.85)
    p.put(sm(1.70, 1.76, z), FUR_DARK, 0.25)
    # The dark flash a hamster has behind each cheek, and a warm blush on the sacks.
    p.put(gauss(at_ - 1.42 + 2.2 * (z - 1.62), 0.10) * sm(1.555, 1.60, z) * sm(1.70, 1.65, z), 0x5a3418, 0.75)
    p.put(gauss(at_ - 0.98, 0.32) * gauss(z - 1.604, 0.024), 0xd98a5c, 0.32)
    p.put(front * gauss(ax - EYE_X, 0.040) * gauss(z - EYE_Z + 0.002, 0.030), 0x6a3a1c, 0.70)
    # Mouth, and the dots of his whiskers.
    p.put(front * gauss(z - mouth_z(ax), 0.0052) * sm(0.064, 0.054, ax), 0x4a231c, 0.95)
    p.put(front * gauss(ax, 0.0036) * sm(1.598, 1.606, z) * sm(1.646, 1.636, z), 0x6d3a30, 0.8)
    for wx, wz in ((0.034, 1.624), (0.048, 1.616), (0.040, 1.608), (0.056, 1.628)):
        p.put(front * sm(1.0, 0.6, np.hypot(ax - wx, z - wz) / 0.0036), 0x5e3a24, 0.85)
    # An old cut down his left cheek.
    s = x - 0.150 - 0.35 * (z - 1.60)
    on = front * sm(1.560, 1.568, z) * sm(1.652, 1.644, z)
    p.put(on * gauss(s, 0.0085), 0x9c5a48, 0.75).put(on * (np.abs(s) < 0.0032), 0xf0c4b0)
    return p.c


add('head', hamster_head, 28, hv(HEAD_Z), (460, 300), paint_head, head_only, ao=0.28, bump=0.8)

# ---- nose and teeth
add('nose', slab((0, -0.190, 1.645), (0.0235, 0.022, 0.0155), 2.5), 8, [0, 0.45, 0.72, 1.0], (50, 44),
    lambda u, v, P, N: skin(Paint(u.shape, 0xcf7a74), P, 0.6).put(gauss(P[..., 2] - 1.654, 0.005) * gauss(P[..., 0], 0.012), 0xf7c0b2, 0.8)
    .put(sm(1.0, 0.6, np.hypot((np.abs(P[..., 0]) - 0.011) / 0.005, (P[..., 2] - 1.640) / 0.0045)), 0x5a2824).put(sm(1.637, 1.632, P[..., 2]), 0x8d4a45, 0.7).c, head_only, ao=0.2, bump=0.4)
for s, n in ((1, 'L'), (-1, 'R')):
    add(f'tooth{n}', slab((s * 0.0118, -0.190, 1.584), (0.0110, 0.0075, 0.0220), 5), 6, [0.25, 0.6, 1.0], (26, 34),
        lambda u, v, P, N: Paint(u.shape, 0xf6ecca).put(sm(1.588, 1.602, P[..., 2]), 0xb08a4a, 0.8).mul(1 + 0.05 * noise(P * np.array([1, 1, 0.2]), 260)).c, head_only, ao=0.15, bump=0.3)


# ---- eyes: dark, steady, half closed
def eyeball(s):
    c = np.array([s * EYE_X, EYE_Y, EYE_Z])
    f = np.array([s * 0.30, -1, 0.0])
    f = f / np.linalg.norm(f)
    side = np.array([-f[1], f[0], 0.0])

    def fn(u, v, fine):
        a, e = u * 2 * PI, v * math.radians(105)
        return c + EYE_R * (np.cos(e)[..., None] * f + (np.sin(e) * np.cos(a))[..., None] * side + np.sin(e)[..., None] * np.sin(a)[..., None] * np.array([0, 0, 1.0]))

    def paint(u, v, P, N):
        q = (P - c) / EYE_R
        h, z = q @ side + s * 0.16, q[..., 2] + 0.16  # straight ahead, under the lid
        r = np.hypot(h, z)
        p = Paint(u.shape, 0xf3ead6)
        p.put(sm(0.70, 1.0, r), 0xb99a80, 0.6)
        p.put(r < 0.62, 0x241208)
        p.put(r < 0.55, 0x7a431a)
        p.put(sm(0.30, 0.55, r) * (r < 0.55) * sm(0.2, -0.4, z), 0xd08a34, 0.8)
        p.put(r < 0.29, 0x0c0705)
        return p.put(np.hypot(h - 0.20, z - 0.20) < 0.115, 0xffffff).c
    return fn, paint


def eyelid(s, upper, edge, tilt):
    c = np.array([s * EYE_X, EYE_Y, EYE_Z])

    def fn(u, v, fine):
        a = (u - 0.5) * 2 * math.radians(89)
        far = 118 if upper else -105
        e = np.radians(far + (edge + tilt * np.sin(a) - far) * v)
        r = EYE_R * ((1.10 if upper else 1.07) + (0.07 if upper else 0.01) * v)
        a = a + 0.36
        ca = np.cos(a) * np.cos(e)
        return c + np.stack([s * r * np.sin(a) * (0.55 + 0.45 * np.cos(e)), -r * ca, r * np.cos((u - 0.5) * 2 * math.radians(89)) ** 0.6 * np.sin(e)], -1)

    def paint(u, v, P, N):
        p = coat_of(u * 9, (1 - v if upper else v) * 4, P, 0.0 if upper else 0.35, 4, 0.6)
        p.put(sm(0.3, 0.9, v), 0x8a4f22 if upper else 0xa06a3c, 0.45)
        return p.put(v > 0.86, 0x1c0f08).c
    return fn, paint, lambda P: c


for s, n in ((1, 'L'), (-1, 'R')):
    fn, paint = eyeball(s)
    add(f'eye{n}', fn, 10, [0, 0.35, 0.68, 1.0], (80, 70), paint, head_only, ao=0.1, bump=0.0)
    fn, paint, axis = eyelid(s, True, 6, 5)
    add(f'lid{n}', fn, 7, 3, (80, 44), paint, head_only, closed=False, axis=axis, ao=0.2)
    fn, paint, axis = eyelid(s, False, -30, 4)
    add(f'low{n}', fn, 7, 2, (70, 30), paint, head_only, closed=False, axis=axis, ao=0.2)
    M.lock(f'brow{n}', [(s * 0.018, -0.160, 1.694), (s * 0.046, -0.170, 1.704), (s * 0.084, -0.160, 1.715), (s * 0.124, -0.132, 1.717), (s * 0.166, -0.114, 1.696)],
           [(0.008, 0.012), (0.014, 0.018), (0.014, 0.018), (0.011, 0.014), (0.001, 0.001)], (0, 0, 1), (0x4a2a14, 0x231208, 0x8a5a30), sides=6, segs=5, size=(54, 80), weights=head_only, mirror=False)

# ---- round ears, out through the helmet
EAR_C = np.array([0.236, 0.004, 1.766])


def ear(notch):
    def fn(u, v, fine):
        """A cup: v runs from the middle of its inside, over the rim, to the middle of its back."""
        a = u * 2 * PI
        r = np.interp(v, [0, 0.35, 0.5, 0.62, 1.0], [0.0, 0.052, 0.068, 0.063, 0.0])
        h = np.interp(v, [0, 0.35, 0.5, 0.62, 1.0], [0.004, -0.010, -0.022, -0.004, 0.026])
        if notch:
            r = r * (1 - 0.40 * np.clip(1 - np.abs(((u - 0.13 + 0.5) % 1) - 0.5) / 0.075, 0, 1) * sm(0.2, 0.45, v))
        if fine:
            h = h + 0.003 * noise2(a * 3, v * 9, 1)
        o = np.array([0.24, -0.97, 0.0])
        side = np.array([0.97, 0.24, 0.0])
        return EAR_C + (r * np.cos(a))[..., None] * side + (r * np.sin(a))[..., None] * np.array([0, 0, 1.0]) - h[..., None] * o
    return fn


def paint_ear(u, v, P, N):
    p = coat_of(u * 24, v * 7, P, 0.0, 8, 0.55)
    inner = sm(0.42, 0.34, v)
    p.put(inner, 0xc98074, 0.95).put(inner * sm(0.30, 0.0, v), 0x8a463e, 0.6)
    p.put(sm(0.30, 0.42, v) * sm(0.50, 0.44, v) * (noise2(u * 60, v * 3, 3) > -0.1), CREAM, 0.7)
    return p.c


for s, n in ((1, 'L'), (-1, 'R')):
    f_ = ear(s > 0)
    add(f'ear{n}', (lambda f, k: lambda u, v, fine: f(u, v, fine) * np.array([k, 1, 1]))(f_, s), 13, [0, 0.33, 0.5, 0.62, 1.0], (110, 100), paint_ear, head_only, ao=0.35,
        axis=lambda P, k=s: EAR_C * [k, 1, 1] + 0 * P)

# ================================================================ kabuto: a low ribbed bowl
BZ, BH = 1.726, 0.098
RIBS = 16


def bowl(u, v, fine):
    t = turn(u)
    r = np.interp(v, [0, 0.06, 0.13, 0.17], [1.02, 1.075, 1.06, 1.0])
    a = np.clip((v - 0.13) / 0.87, 0, 1) * PI / 2
    r = r * np.where(v > 0.13, np.clip(np.cos(a), 0, 1) ** 0.72, 1.0)
    z = BZ - 0.012 + np.minimum(v / 0.13, 1) * 0.020 + BH * np.sin(a)
    # The brim stands out a little over his brow, and is cut up over the eyes.
    f = sm(0.35, 1.0, np.cos(t)) * sm(0.17, 0.03, v)
    if fine:
        r = r + 0.030 * np.abs(np.cos(t * RIBS / 2)) ** 14 * sm(0.18, 0.24, v) * sm(1.0, 0.8, v)
    return ring(t, 0.180 * r, (0.180 + 0.012 * f) * r, 0.0, z + 0.010 * f)


def paint_bowl(u, v, P, N):
    t = turn(u)
    p = lacquer(Paint(u.shape, 0x272a40), P, N, 0.85)
    rib = np.abs(np.cos(t * RIBS / 2)) ** 14
    p.put(sm(0.25, 0.6, rib) * (v > 0.17), gold(u.shape, P, N).c, 0.95)
    q = np.abs(((t * RIBS / (2 * PI)) % 1) - 0.5)
    p.put(np.hypot((q - 0.0) * 0.07 * (1 - v * 0.6) / 0.0062 * 1.0, (v - 0.30) * 0.17 / 0.0062) < 1, GOLD_LIGHT)
    p.put(v < 0.17, gold(u.shape, P, N).c)
    p.put((v < 0.17) & uroko(u * 34, v / 0.17), 0x5a3a14, 0.7)
    p.put(np.abs(v - 0.175) < 0.012, 0x0d0d14)
    p.put(v > 0.86, gold(u.shape, P, N).c)
    return p.put(np.abs(v - 0.86) < 0.012, 0x0d0d14).c


add('bowl', bowl, 18, [0, 0.06, 0.15, 0.36, 0.60, 0.82, 1.0], (330, 140), paint_bowl, head_only, ao=0.5)

# ---- the neck guard: four flaring plates
NG = 4


def guard_at(t, v, off=0.0):
    i, f = stepped(v, NG)
    r = 0.186 * v ** 0.92 + 0.012 * f + off
    return ring(t, 0.172 + r, 0.168 + r * 0.98, 0.004 + 0.014 * v, 1.738 - 0.130 * v ** 1.25 - 0.004 * f)


GAP = 1.24


def guard(u, v, fine):
    gap = GAP + 0.10 * v
    return guard_at(gap + u * (2 * PI - 2 * gap), v, 0.0)


def paint_guard(u, v, P, N):
    gap = GAP + 0.10 * v
    t = gap + u * (2 * PI - 2 * gap)
    p = lames(Paint(u.shape, LACQUER), t * 6.2, v * NG, P, N)
    g = gold(u.shape, P, N).c
    p.put(v > 0.915, g).put(np.abs(v - 0.915) < 0.010, 0x0d0d14)
    e = np.minimum(u, 1 - u) * 2 * (PI - gap) * (0.17 + 0.18 * v)
    return p.put(e < 0.016, g).put(np.abs(e - 0.018) < 0.003, 0x0d0d14).c


add('guard', guard, 20, STEP(NG), (560, 180), paint_guard, head_only, closed=False, axis=lambda P: np.array([0, 0, 1.55]), ao=0.7)


# ---- its front corners, turned back beside his face
def wing(u, v, fine):
    vv = 0.10 + 0.42 * v
    base = guard_at(GAP + 0.10 * vv + 0.02 + 0 * u, vv, 0.006)
    out = xyz(0.080 * np.sin(u * PI * 0.55), -0.014 * np.sin(u * PI) + 0.066 * u ** 1.6, 0.016 * u + 0.010 * np.sin(u * PI))
    return base + out * (0.85 + 0.25 * v)[..., None]


def paint_wing(u, v, P, N):
    p = lacquer(Paint(u.shape, 0x4a5072), P, N, 1.3)
    mon(p, (u - 0.5) * 0.098, (0.5 - v) * 0.090, 0.028, GOLD_LIGHT, LACQUER_DARK)
    e = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
    return p.put(e < 0.10, gold(u.shape, P, N).c).put(np.abs(e - 0.11) < 0.018, 0x0d0d14).c


add('wing', wing, 4, 2, (90, 84), paint_wing, head_only, closed=False, mirror=True, axis=lambda P: np.array([0.18, 0.12, 1.66]), ao=0.4)

# ---- the horns: one great crescent of gilt
CREST = tube([(-0.475, -0.09, 1.836), (-0.425, -0.108, 1.8), (-0.33, -0.138, 1.768), (-0.17, -0.186, 1.757), (0, -0.21, 1.758), (0.17, -0.186, 1.757), (0.33, -0.138, 1.768), (0.425, -0.108, 1.8), (0.475, -0.09, 1.836)],
             [(0.001, 0.001), (0.007, 0.021), (0.009, 0.042), (0.011, 0.038), (0.012, 0.028), (0.011, 0.038), (0.009, 0.042), (0.007, 0.021), (0.001, 0.001)], (0, 0, 1))


def paint_crest(u, v, P, N):
    s = np.sin(u * 2 * PI)
    p = metal(Paint(u.shape, 0xdcae48), P, N, 0.8, 0.0, 0.6)
    p.put(np.abs(np.abs(s) - 0.52) < 0.09, GOLD_DARK, 0.9)
    p.put(sm(0.72, 0.85, s), GOLD_LIGHT, 0.8)
    p.put((np.abs(s) < 0.40) & uroko(v * 62, (s + 0.40) / 0.80) & (np.abs(v - 0.5) > 0.045), GOLD_DARK, 0.45)
    p.put(sm(-0.7, -0.95, s), GOLD_DARK, 0.5)
    p.put(sm(0.8, 1.1, fbm(P, 22)), GOLD_DARK, 0.4)
    # Nicked by a sword, once.
    return p.put(gauss(v - 0.79 - 0.012 * s, 0.006) * (s > -0.2), 0x3b260c, 0.85).c


add('crest', CREST, 6, [0, 0.06, 0.14, 0.24, 0.36, 0.5, 0.64, 0.76, 0.86, 0.94, 1.0], (90, 420), paint_crest, head_only, ao=0.2)


def boss(u, v, fine):
    a = u * 2 * PI
    r = 0.044 * np.minimum(v / 0.8, 1.0)
    d = 0.014 * np.sqrt(np.clip(1 - (v / 0.95) ** 2, 0, 1)) - 0.014 * sm(0.8, 1.0, v)
    return xyz(r * np.cos(a), -0.220 - d, 1.768 + r * np.sin(a))


add('boss', boss, 12, [0, 0.5, 0.8, 1.0], (90, 60), lambda u, v, P, N: mon(gold(u.shape, P, N), P[..., 0], P[..., 2] - 1.768, 0.037, GOLD_LIGHT, 0x2b2c40).c, head_only, ao=0.1, axis=lambda P: np.array([0, 0, 1.768]))

# ---- the helmet's cord, down behind the cheeks and tied under the chin


def on_head(t, z, off):
    """A point `off` outside the head at heading `t`."""
    uu = np.linspace(0, 1, 2001)
    u = np.interp(t, hang_(uu), uu)
    q = hamster_head(np.array(u), np.array(float(hv(z))), False)
    n = np.array([math.sin(t), -math.cos(t), -0.5 * sm(1.60, 1.53, z)])
    return tuple(q + off * n / np.linalg.norm(n))


for s, n in ((1, 'L'), (-1, 'R')):
    path = [on_head(s * a, z, 0.006) for a, z in ((1.36, 1.722), (1.30, 1.665), (1.18, 1.610), (0.98, 1.562), (0.66, 1.530), (0.0, 1.520))]
    add(f'cord{n}', tube(path, [(0.0125, 0.0125)] * 6, (0, -0.3, 1)), 4, 9, (24, 170), silk(76), head_only, ao=0.3)
CK = np.array(on_head(0, 1.522, 0.016))
add('chin_knot', slab(CK, (0.020, 0.015, 0.016), 2.4), 6, SLAB_V, (24, 22), silk(9), head_only, ao=0.2)

result = M.finish()
