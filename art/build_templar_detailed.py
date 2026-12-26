"""
Generates the Templar Body: the Candle Knight, a penitent crusader who wears his own chapel. A great iron helm under a crown of burning
candles, bell-shaped shoulders caked in wax, and a wide Team-coloured surcoat with a cross, bound in chains.

    python art/build_templar_detailed.py [--save] [--no-ao]

A painted Body: how it is made, and the flags, are in art/painted_body.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from painted_body import *  # noqa: E402,F403
import body_common as bc  # noqa: E402

M = Model('templar_detailed')  # nothing may rise above z 1.84
add = M.add

# ---- colours (sRGB)
IRON = 0x50535a
IRON_DARK = 0x3c3e44
MAIL = 0x55575a
BRASS = 0xa07c3a
BRASS_LIGHT = 0xdcb866
WAX = 0xe9e1cb
WAX_OLD = 0xd6cebb
WAX_DARK = 0x958d7e
WAX_LIGHT = 0xfdfaf0
PARCHMENT = 0xcdb688
SEAL = 0x6d1f1a
LEATHER = 0x4a3021
SOOT = 0x17140f


def mail(p, P, a, b):
    """Riveted mail: `a` counts the rings across, `b` the rows."""
    row = np.floor(b)
    x = a + 0.5 * (row % 2)
    dx, dy = (x - np.floor(x) - 0.5) * 2, (b - row - 0.5) * 2
    r = np.hypot(dx, dy * 0.9)
    hoop = gauss(r - 0.72, 0.30)
    p.mul(0.36 + 0.95 * hoop * (0.85 + 0.30 * dy))
    p.mul(1 + 0.12 * noise(P, 12) + 0.08 * noise(P, 50))
    return p.put(sm(0.45, 1.1, noise(P, 9) + 0.5 * noise(P, 40)), 0x5e3a26, 0.45)


# ================================================================ the trunk every layer lies on
TRUNK = profile([  # z: half width, half depth, y of the middle
    (0.18, 0.360, 0.322, 0.014), (0.45, 0.316, 0.276, 0.011), (0.75, 0.262, 0.222, 0.006), (0.98, 0.212, 0.172, 0.004), (1.10, 0.194, 0.152, 0.002),
    (1.22, 0.204, 0.160, 0.002), (1.36, 0.212, 0.168, 0.004), (1.45, 0.196, 0.148, 0.008), (1.53, 0.140, 0.112, 0.008), (1.58, 0.090, 0.085, 0.008)])


def trunk(t, z, off=0.0):
    rx, ry, y0 = TRUNK(z)
    return ring(t, rx + off, ry + off, y0, z)


# ---------------------------------------------------------------- the hauberk, seen in the slits, under the arms and under the hem
MAIL_Z = np.array([0.215, 0.40, 0.62, 0.84, 1.03, 1.18, 1.38, 1.52])
mz = lambda v: 0.215 + v * (1.52 - 0.215)


def hauberk(u, v, fine):
    z, t = mz(v), turn(u)
    d = 0.006 * sm(1.0, 0.4, z) * np.cos(8 * t)
    if fine:
        d = d + 0.005 * noise2(t * 5, z * 6, 3)
    return trunk(t, z + 0.012 * sm(0.34, 0.215, z) * np.cos(5 * t + 1), d - 0.004)


def paint_hauberk(u, v, P, N):
    p = mail(Paint(u.shape, MAIL), P, u * 92, mz(v) / 0.0165)
    p.put(sm(0.030, 0.006, mz(v) - 0.215), BRASS, 0.75)
    return dirt(p, P, 0.40, alpha=0.5).c


add('hauberk', hauberk, 20, (MAIL_Z - 0.215) / (1.52 - 0.215), (380, 230), paint_hauberk, robe_weights)

# ================================================================ the surcoat (Team colour): a wide sheet before and one behind
Z0, Z1 = 0.285, 1.555
COAT_Z = np.array([Z0, 0.36, 0.52, 0.70, 0.88, 1.03, 1.11, 1.20, 1.33, 1.45, 1.555])
_spread = profile([(0.28, 1.12), (0.80, 1.28), (1.08, 1.44), (1.30, 1.30), (1.45, 1.15), (1.56, 1.2)])
SPREAD = lambda z: _spread(z)[0]
COAT_US = 16
TATTER = np.array([0.010, 0.050, 0.004, 0.030, 0.062, 0.012, 0.000, 0.034, 0.006, 0.046, 0.020, 0.000, 0.026, 0.066, 0.010, 0.036, 0.018])


def coat(side):
    def fn(u, v, fine):
        a, z = u * 2 - 1, Z0 + v * (Z1 - Z0)
        t = a * SPREAD(z)
        skirt = sm(1.06, 0.45, z)
        wave = 0.5 + 0.5 * np.cos(5 * PI * a + (0.9 if side else 0.0) + 0.7 * np.sin(z * 4 + side))
        d = 0.020 + skirt * (0.012 + 0.030 * wave)
        if fine:
            belt = gauss(z - 1.17, 0.07) + gauss(z - 1.02, 0.09)
            d = d + 0.0055 * belt * np.cos(30 * t + 3 * np.sin(5 * t))
            d = d + 0.009 * (0.35 + skirt) * noise2(a * 6, z * 2.4, 5 + side * 9) + 0.004 * noise2(a * 20 + z * 5, z * 6, 7)
        rag = np.interp(u, np.linspace(0, 1, COAT_US + 1), TATTER if side else TATTER[::-1])
        zz = z + sm(0.46, Z0, z) * rag * 1.25
        return trunk(t + (PI if side else 0.0), zz, d)
    return fn


def cross_mask(x, z, top, foot, arm_z, reach, grow=0.0):
    """A cross pattee: arms that swell to their ends. (Distances outside it are positive.)"""
    up = np.where(z > arm_z, (z - arm_z) / (top - arm_z), (arm_z - z) / (arm_z - foot))
    vert = np.abs(x) - (0.030 + 0.034 * np.clip(up, 0, 1.2) ** 2.2 + grow)
    vert = np.maximum(vert, np.maximum(z - top - grow, foot - grow - z))
    k = np.abs(x) / reach
    hor = np.maximum(np.abs(z - arm_z) - (0.030 + 0.034 * np.clip(k, 0, 1.2) ** 2.2 + grow), np.abs(x) - reach - grow)
    return np.minimum(vert, hor)


def paint_coat(side):
    def paint(u, v, P, N):
        a, z = u * 2 - 1, Z0 + v * (Z1 - Z0)
        rx, ry, _ = TRUNK(z)
        s = a * SPREAD(z)
        x = rx * np.sin(s)
        p = Paint(u.shape, 0xd0d0d0)
        edge = (SPREAD(z) - np.abs(s)) * 0.5 * (rx + ry)
        side_band = (edge > 0.006) & (edge < 0.034) & (z < 1.06)
        hem = (z > 0.395) & (z < 0.460) & (edge > 0.006)
        p.put(side_band | hem, TEAM_DARK)
        p.put(side_band & ~hem & knot(z / 0.050, (edge - 0.006) / 0.028), TEAM_LIGHT, 0.95)
        p.put(hem & vine(u * 11, (z - 0.395) / 0.065), TEAM_LIGHT, 0.95)
        c = cross_mask(x, z, 1.405, 0.520, 1.262, 0.150)
        wear = noise(P, 50) + 0.6 * noise(P, 160)
        p.put((c < 0.011) & (c > 0), TEAM_LIGHT)
        p.put(c <= 0, 0x484848)
        p.put((c < -0.008) & (c > -0.012) & (((x + z) * 90) % 1 < 0.6), 0xb0b0b0, 0.8)
        p.put((c <= 0) & (wear > 0.85), 0x8c8c8c, 0.6)
        cloth(p, P, 0.07)
        wave = 0.5 + 0.5 * np.cos(5 * PI * a + (0.9 if side else 0.0) + 0.7 * np.sin(z * 4 + side))
        p.mul(1 - 0.34 * sm(1.06, 0.5, z) * sm(0.55, 0.0, wave))
        p.put(sm(0.9, 1.4, noise(P, 12) + 0.5 * noise(P, 45)), 0x6d675c, 0.35)
        dirty = sm(0.62, 0.28, z + 0.12 * noise2(u * 9, z * 5, 2) + 0.07 * noise2(u * 44, z * 16, 8))
        return p.put(dirty, 0x524a40, 0.60).c
    return paint


for i, nm in enumerate(('coat_front', 'coat_back')):
    add(nm, coat(i), COAT_US, (COAT_Z - Z0) / (Z1 - Z0), (330, 470), paint_coat(i), robe_weights, closed=False, team=True,
        axis=lambda P: P * np.array([0, 0, 1]))

# ================================================================ mail cape of the coif
CAPE = profile([(0.0, 0.088, 0.088, 1.625), (0.30, 0.125, 0.118, 1.575), (0.62, 0.196, 0.168, 1.515), (0.85, 0.222, 0.196, 1.455), (1.0, 0.232, 0.204, 1.405)])


def cape(u, v, fine):
    t = turn(u)
    rx, ry, z = CAPE(v)
    zig = 0.018 * v ** 4 * np.cos(12 * t)
    d = 0.004 * np.cos(6 * t) * v + (0.004 * noise2(np.sin(t) * 5, np.cos(t) * 5 + v * 4, 6) if fine else 0)
    # Up over the shoulders at the sides, long before and behind.
    return ring(t, rx + d, ry + d, 0.010, z + zig + 0.045 * v * np.sin(t) ** 2 - 0.02 * v * np.cos(t) ** 2)


def paint_cape(u, v, P, N):
    p = mail(Paint(u.shape, 0x74767a), P, u * 74, v * 17)
    p.put(sm(0.93, 0.97, v), BRASS, 0.7)
    return p.c


def cape_weights(p):
    return bc.blend(bc.trunk_weights(p, neck=(1.585, 1.68)), {f"upperArm_{'L' if p.x > 0 else 'R'}": 1}, 0.30 * bc.smooth(0.10, 0.22, abs(p.x)))


add('cape', cape, 20, [0, 0.25, 0.5, 0.75, 1], (380, 100), paint_cape, cape_weights, axis=lambda P: np.array([0, 0, 1.35]))

# ================================================================ wax


def paint_wax(u, v, P, N, base=WAX_OLD):
    p = Paint(u.shape, base)
    p.mul(1 + 0.05 * noise(P, 14))
    p.put(sm(0.05, -0.75, N[..., 2] + 0.12 * noise(P, 22)), WAX_DARK, 0.75)
    p.put(sm(0.45, 1.15, noise(P, 20) + 0.35 * noise(P, 70)), 0x9d9687, 0.35)
    # It shines: a soft light on what faces up in front, and a small hard one.
    glint = np.clip(N @ (np.array([0.22, -0.62, 0.75]) / 0.998), 0, 1)
    p.put(sm(0.80, 0.99, glint), WAX_LIGHT, 0.35)
    p.put(sm(0.970, 0.990, glint), 0xffffff, 0.55)
    return p.put(sm(0.93, 1.0, v), 0x7f786b, 0.55)


class Drips:
    """Where wax has run to, round a piece: (u, half width in u, length) of every run, over a skin of length `base`."""

    def __init__(self, base, runs):
        self.base, self.runs = base, runs

    def near(self, u):
        """The run each column is on: its middle, and how far off it (1 at its edge)."""
        best_c, best_k = u * 0, u * 0 + 99.0
        for c, w, _ in self.runs:
            off = (u - c + 0.5) % 1.0 - 0.5
            k = np.abs(off) / w
            best_c, best_k = np.where(k < best_k, u - off, best_c), np.minimum(best_k, k)
        return best_c, best_k

    def __call__(self, u):
        u = np.asarray(u, float)
        L = self.base + 0 * u
        for c, w, n in self.runs:
            k = np.abs((u - c + 0.5) % 1.0 - 0.5) / w
            # Straight sides and a round end.
            end = n - min(0.10, 0.6 * n) * (np.clip(k, 0, 0.9) / 0.9) ** 2.5
            L = np.maximum(L, self.base + end * sm(1.10, 0.88, k))
        return L

    def us(self):
        """Mesh columns that catch the edges and the round ends of every run."""
        us = []
        for c, w, _ in sorted(self.runs):
            us += [x for x in (c - 1.10 * w, c - 0.86 * w, c - 0.42 * w, c + 0.42 * w, c + 0.86 * w, c + 1.10 * w) if 0.004 < x < 0.996]
        keep = [0.0]
        for x in sorted(us):
            if x - keep[-1] > 0.0065:
                keep.append(x)
        return np.array(keep + [1.0])


def wax_paint(drips):
    """Wax whose runs are round: grey at their sides and under the drop, a shine on its belly."""
    def paint(u, v, P, N):
        p = paint_wax(u, v, P, N)
        c, k = drips.near(u)
        run = sm(0.02, 0.10, drips(u) - drips.base)
        p.put(run * sm(0.50, 1.0, k) * sm(0.30, 0.60, v), WAX_DARK, 0.75)
        p.put(run * sm(0.90, 0.99, v), WAX_DARK, 0.85)
        p.put(gauss(v - 0.70, 0.07) * run * 0.5, WAX_DARK, 0.6)
        p.put((1 - run) * sm(0.80, 1.0, v), WAX_DARK, 0.6)
        return p.put(run * gauss(v - 0.855, 0.040) * gauss(k, 0.42), 0xffffff, 0.75)
    return paint


def wax(base, drips, s0, thick, out_from, closed=True):
    """Wax over the surface `base(u, s)` from s 0 to `drips(u)`; its first half (v < 0.4) always reaches `s0`."""
    wrap = (lambda x: x % 1.0) if closed else (lambda x: np.clip(x, 0, 1))

    def fn(u, v, fine):
        L = drips(u)
        s = np.where(v < 0.4, v / 0.4 * s0, s0 + (v - 0.4) / 0.6 * (L - s0))
        run = sm(0.02, 0.10, L - drips.base)
        # A run is narrow in its neck and hangs in a drop at its end.
        c, k = drips.near(u)
        swell = 1 + run * sm(1.25, 1.05, k) * (0.26 * gauss(v - 0.88, 0.10) - 0.30 * gauss(v - 0.64, 0.14))
        u = c + (u - c) * np.where(k < 1.3, swell, 1.0)
        u = u % 1.0 if closed else np.clip(u, 0, 1)
        P = base(u, s)
        e = 0.012
        n = np.cross(base(wrap(u + e), np.maximum(s, 0.02)) - base(wrap(u - e), np.maximum(s, 0.02)), base(u, s + e) - base(u, np.maximum(s - e, 0)))
        n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
        n = n * np.where(((P - out_from) * n).sum(-1, keepdims=True) < 0, -1, 1)
        d = thick * (0.8 + run * (1 - 0.35 * np.clip(k, 0, 1) ** 2) * (0.25 + 2.0 * gauss(v - 0.88, 0.12))) * sm(1.0, 0.90, v) - 0.004 * sm(0.92, 1.0, v)
        if fine:
            d = d + 0.0020 * noise2(np.sin(u * 2 * PI) * 9, np.cos(u * 2 * PI) * 9 + s * 3, 12)
        return P + n * d[..., None]
    return fn


# ================================================================ the helm
HELM_W = profile([(1.490, 0.172, 0.182, 0.172), (1.53, 0.156, 0.168, 0.158), (1.60, 0.160, 0.172, 0.162), (1.69, 0.173, 0.182, 0.176), (1.75, 0.190, 0.194, 0.192)])
TOP = 1.738


def helm_at(t, z, off=0.0, k=1.0):
    """The point of the helm's wall at heading `t` and height `z` (its lower edge dips in front); `k` scales it in to the middle."""
    w, f, b = HELM_W(z)
    front = sm(0.1, 1.0, np.cos(t))
    keel = 1 + 0.085 * gauss(t, 0.30) * sm(1.77, 1.70, z)
    r = np.where(np.cos(t) > 0, f, b) * keel
    zz = z - 0.032 * front * sm(1.65, 1.50, z) + 0.006 * np.sin(t) * sm(1.70, 1.77, z)
    return xyz((w + off) * k * np.sin(t), 0.010 - (r + off) * k * np.cos(t), zz)


HELM = profile([  # v from the middle of the top down the wall and in: scale, height, stands out
    (0.0, 0.001, TOP - 0.006, 0), (0.13, 0.90, TOP - 0.008, 0), (0.16, 0.955, TOP + 0.010, 0), (0.19, 1.0, TOP + 0.010, 0.004), (0.215, 1.0, TOP - 0.002, 0.008),
    (0.25, 1.0, TOP - 0.028, 0.007), (0.28, 1.0, TOP - 0.036, 0.0), (0.45, 1.0, 1.650, 0), (0.62, 1.0, 1.598, 0), (0.78, 1.0, 1.552, 0), (0.88, 1.0, 1.512, 0.0),
    (0.93, 1.0, 1.492, 0.004), (0.95, 0.96, 1.490, 0), (1.0, 0.72, 1.55, 0)])
HELM_VS = [0, 0.13, 0.175, 0.215, 0.25, 0.28, 0.45, 0.62, 0.78, 0.93, 0.95, 1.0]


def helm(u, v, fine):
    t = turn(u)
    k, z, off = HELM(v)
    if fine:
        wall = (v > 0.28) & (v < 0.92)
        off = off + wall * (0.0045 * noise2(np.sin(t) * 4, np.cos(t) * 4 + z * 22, 3) + 0.002 * noise2(np.sin(t) * 13, np.cos(t) * 13 + z * 70, 4))
        # The seams of its plates: a lap round the middle and one behind each ear; rivets.
        off = off + wall * (0.004 * sm(1.603, 1.609, z + 0.03 * np.cos(t)) - 0.003 * gauss(np.abs(t) - 1.75, 0.02))
        off = off + 0.0035 * rivets(t, z)
        off = off - 0.006 * breaths(t, z)
    return helm_at(t, z, off, k)


def rivets(t, z):
    """Domes along the lap, the rim and the seams: 0..1."""
    row = lambda zz, n: gauss(np.hypot((t * n / (2 * PI) + 0.5) % 1.0 - 0.5, 0) * 2 * PI / n * 0.15, 0.0042) * gauss(z - zz, 0.0042)
    col = gauss((np.abs(t) - 1.62) * 0.15, 0.0042) * gauss(((z - 1.51) / 0.036) % 1.0 - 0.5, 0.12) * (z < 1.71)
    return np.clip(row(TOP - 0.016, 26) + row(1.592 - 0.03 * np.cos(t), 24) + col, 0, 1)


def breaths(t, z):
    """The breath holes, on his right cheek only: a small cross of round holes."""
    out = 0.0
    for i, j in [(i, j) for i in range(-2, 3) for j in range(-2, 3) if i == 0 or j == 0 or abs(i) + abs(j) == 2]:
        out = np.maximum(out, sm(1.0, 0.6, np.hypot((t + 0.62 - i * 0.088) * 0.15, z - 1.560 - j * 0.0135) / 0.0052))
    return out


def paint_helm(u, v, P, N):
    t = turn(u)
    k, z, off = HELM(v)
    p = metal(Paint(u.shape, IRON), P, N, 1.0, 0.24)
    p.put(sm(1.603, 1.598, z + 0.03 * np.cos(t)) * (v < 0.93), IRON_DARK, 0.40)
    p.put((v > 0.18) & (v < 0.272), IRON_DARK, 0.45)
    p.put(np.abs(z + 0.03 * np.cos(t) - 1.604) < 0.0022, SOOT, 0.8)
    p.put(gauss(np.abs(t) - 1.75, 0.018) * (v > 0.28), SOOT, 0.7)
    p.put(rivets(t, z), 0x9a9890, 0.8)
    p.put(breaths(t, z) * (v > 0.3), 0x0c0a09)
    # A blow that nearly came through, across his left cheek; the pool of wax the candles stand in.
    cut = np.abs(z - 1.572 - 0.55 * 0.15 * (t - 0.75)) / (0.0045 * sm(0.50, 0.12, np.abs(t - 0.78)) + 1e-6)
    p.put((cut < 1) * (v > 0.3), 0xd0cfc8, 0.9).put((cut < 0.45) * (v > 0.3), SOOT, 0.9)
    p.put(sm(0.165, 0.150, v), Paint(u.shape, WAX).mul(0.86 + 0.14 * noise(P, 40)).c)
    # Rust wept down from the rivets, soot under the crown, wear on the lower edge.
    weep = sm(0.35, 1.0, noise2(t * 14, z * 5, 9)) * sm(1.50, 1.60, z)
    p.put(weep * (v > 0.28), 0x5d3521, 0.42)
    p.put(sm(1.69, 1.77, z) * sm(-0.2, 0.7, noise2(t * 5, z * 8, 19)), SOOT, 0.45)
    p.put((v > 0.90) & (v < 0.95), 0x8f8e8a, 0.6)
    p.put(v > 0.952, 0x0e0c0b)
    return p.c


head_w = bc.rigid('head')
add('helm', helm, 20, HELM_VS, (480, 270), paint_helm, head_w)

# The reinforced cross on its face: a bar round it that holds the sights, and one down its middle.
SIGHT = 1.664
BEVEL = [0, 0.10, 0.90, 1]


def bar(u, v, fine):
    a = (u * 2 - 1) * 1.30
    h = 0.030 + 0.012 * sm(0.75, 1.3, np.abs(a)) + 0.004 * gauss(a, 0.3)
    off = np.interp(v, BEVEL, [-0.002, 0.011, 0.011, -0.002])
    z = SIGHT + (v * 2 - 1) * h
    if fine:
        off = off - 0.010 * sm(1.25, 0.9, sight(a, z))
    return helm_at(a, z, off)


def sight(a, z):
    """Distance from the middle of the nearer eye slit: 1 at its edge."""
    b = np.abs(a)
    long = np.maximum(np.maximum(0.17 - b, b - 0.98) / 0.10 + 1, 0)
    return np.maximum(np.abs(z - SIGHT - 0.010 * (b - 0.4)) / 0.0105, long)


def paint_bar(u, v, P, N):
    a = (u * 2 - 1) * 1.30
    z = SIGHT + (v * 2 - 1) * (0.030 + 0.012 * sm(0.75, 1.3, np.abs(a)) + 0.004 * gauss(a, 0.3))
    p = metal(Paint(u.shape, 0x75777b), P, N, 1.0, 0.12)
    rim = (np.abs(v - 0.5) > 0.33) | (np.abs(a) > 1.22)
    q = metal(Paint(u.shape, BRASS), P, N, 1.1, 0.05).put(knot(u * 26, np.clip((np.abs(v - 0.5) - 0.33) / 0.15, 0, 1)), BRASS_LIGHT, 0.5)
    p.put(rim, q.c)
    s = sight(a, z)
    p.put(sm(1.35, 1.05, s), 0x1c1512)
    inside = s < 1.0
    p.put(inside, 0x070505)
    # Embers behind it: a dull glow, and two points that look at you.
    glow = gauss(np.abs(a) - 0.36, 0.17) * gauss(z - SIGHT + 0.002, 0.009)
    p.put(inside * sm(0.15, 1.0, glow), 0xc2410c, 0.95)
    p.put(inside * sm(0.62, 0.95, glow), 0xffb23e)
    p.put(inside * gauss(np.abs(a) - 0.36, 0.035) * gauss(z - SIGHT, 0.005), 0xfff0b8)
    return p.c


add('bar', bar, 16, BEVEL, (300, 72), paint_bar, head_w, closed=False, axis=lambda P: np.array([0, 0, SIGHT]), ao=0.35)


def spine_bar(u, v, fine):
    z = TOP - 0.036 - v * (TOP - 0.036 - 1.502)
    h = 0.120 + 0.10 * np.abs(v - 0.38) ** 1.5 * 1.8
    off = np.interp(u, BEVEL, [-0.002, 0.017, 0.017, -0.002])
    return helm_at((u * 2 - 1) * h, z, off)


def paint_spine(u, v, P, N):
    p = metal(Paint(u.shape, 0x75777b), P, N, 1.0, 0.12)
    p.put(np.abs(u - 0.5) > 0.30, metal(Paint(u.shape, BRASS), P, N, 1.1, 0.05).c)
    p.put((np.abs(u - 0.5) < 0.12) & (np.abs((v * 9) % 1 - 0.5) < 0.10), BRASS_LIGHT)
    p.put((np.abs(np.abs(u - 0.5) - 0.29) < 0.015), SOOT, 0.7)
    return p.c


add('spine_bar', spine_bar, BEVEL, 7, (56, 190), paint_spine, head_w, closed=False, axis=lambda P: np.array([0, 0, SIGHT]), ao=0.6)

# ---------------------------------------------------------------- wax over the helm
HELM_SOFT = profile([(0.0, 0.001, TOP - 0.004, 0), (0.13, 0.90, TOP + 0.006, 0), (0.18, 1.0, TOP + 0.006, 0.0), (0.22, 1.0, TOP - 0.010, 0.007), (0.30, 1.0, TOP - 0.040, 0.004),
                     (0.36, 1.0, TOP - 0.070, 0.0), (1.0, 1.0, 1.492, 0.0)])


def helm_soft(u, s):
    k, z, off = HELM_SOFT(s)
    return helm_at(turn(u), z, off, k)


HELM_RUNS = Drips(0.265, [
    (0.060, 0.030, 0.40), (0.160, 0.034, 0.60), (0.262, 0.036, 0.34), (0.352, 0.030, 0.55),
    (0.602, 0.022, 0.13), (0.690, 0.030, 0.50), (0.795, 0.034, 0.32), (0.905, 0.036, 0.58)])
WAX_VS, BELL_WAX_VS = [0.25, 0.4, 0.64, 0.87, 1.0], [0.12, 0.4, 0.68, 0.88, 1.0]
add('helm_wax', wax(helm_soft, HELM_RUNS, 0.22, 0.0125, np.array([0, 0.01, 1.64])), HELM_RUNS.us(), WAX_VS, (420, 150), wax_paint(HELM_RUNS), head_w, ao=0.8)

# ================================================================ candles
FLAME = (0xfff3c4, 0xffc23e, 0xf07a14)


def candle(name, foot, way, r, h, lit=True, bend=(0, 0, 0), flame=1.0, weights=head_w, texels=1.0, root=None):
    """A stub on `foot` toward `way`, `r` thick, `h` tall, melted wider at its foot, its tip pushed over by `bend`."""
    foot, way, bend = (np.array(x, float) for x in (foot, way, bend))
    way = way / np.linalg.norm(way)
    at = lambda k: foot + way * h * k + bend * k ** 2
    ref = (0.3, 1, 0.1)
    # On a wall (`root`: how far into it the foot goes) it tapers in; on a flat it spreads.
    first = (at(-0.08), (r * 1.30, r * 1.25)) if root is None else (at(0) + np.array(root), (r * 0.30, r * 0.30))
    body = tube([first[0], at(0.22), at(0.60), at(0.95), at(1.0), at(0.95)], [first[1], (r * 1.02, r * 1.0), (r * 0.98, r * 1.0), (r * 1.06, r * 1.04), (r * 0.80, r * 0.78), (0.001, 0.001)],
                ref)

    def paint(u, v, P, N):
        p = Paint(u.shape, WAX)
        p = paint_wax(u, v * 0.9, P, N, WAX)
        run = sm(0.1, 0.8, noise2(u * 9, v * 1.4, h * 80))
        p.put(run * sm(0.05, 0.3, v), WAX_LIGHT, 0.25)
        if lit:
            p.put(sm(0.45, 0.80, v), 0xffc36a, 0.55)
            p.put(sm(0.80, 0.95, v), 0xffe6a0, 0.8)
        else:
            p.put(sm(0.66, 0.90, v + 0.10 * noise(P, 60)), SOOT, 0.75)
        return p.c

    add(name, body, 6, [0, 0.2, 0.6, 0.8, 1.0], (52 * texels, 48 * texels), paint, weights, ao=0.45)
    top = at(1.0)
    if lit:
        s = 0.026 * flame
        sway = np.array([0.25, 0.10, 0.0]) * s
        fl = tube([top - way * 0.006, top + way * s * 0.55, top + way * s * 1.4 + sway * 0.6, top + way * s * 2.5 - sway * 0.8], [(0.002, 0.002), (s * 0.56, s * 0.56), (s * 0.32, s * 0.32), (0.0006, 0.0006)], ref)

        def paint_flame(u, v, P, N):
            p = Paint(u.shape, FLAME[1])
            p.put(sm(0.42, 0.10, v), FLAME[0])
            p.put(sm(0.45, 0.95, v), FLAME[2])
            return p.c

        add(name + '_flame', fl, 4, [0, 0.33, 0.62, 1.0], (14, 26), paint_flame, weights, ao=0.0, bump=0)
    else:
        add(name + '_wick', tube([top - way * 0.012, top + way * 0.008, top + way * 0.016 + (0.006, 0, 0)], [(0.003, 0.003), (0.0026, 0.0026), (0.0005, 0.0005)], ref), 3, 2, (8, 10),
            lambda u, v, P, N: Paint(u.shape, SOOT).c, weights, ao=0)


# Round the crown, on its rim in front and stuck to its wall at the sides and behind: heading (0 in front, 90 on his left), how far out from the
# wall, height of the foot, thickness, height, burning, how it leans.
CROWN = [(-97, 0.024, 1.640, 0.0430, 0.160, True, (-0.012, 0.004, 0)), (-50, -0.044, TOP, 0.0350, 0.060, True, (-0.006, -0.004, 0)), (-12, -0.040, TOP, 0.0360, 0.028, False, (0.002, -0.004, 0)),
         (32, -0.042, TOP, 0.0340, 0.048, True, (0.006, -0.004, 0)), (94, 0.022, 1.660, 0.0390, 0.124, True, (0.008, 0, 0)), (136, 0.022, 1.630, 0.0360, 0.120, False, (0.010, 0.010, 0)),
         (177, 0.022, 1.675, 0.0390, 0.122, True, (0, 0.006, 0)), (-140, 0.024, 1.610, 0.0385, 0.174, True, (-0.008, 0.008, 0))]
for i, (deg, off, z, r, h, lit, bend) in enumerate(CROWN):
    t = math.radians(deg)
    candle(f'candle{i}', np.reshape(helm_at(t, z, off), 3), (0.05 * math.sin(t), -0.05 * math.cos(t), 1), r, h, lit, bend, flame=0.58,
           root=(-0.030 * math.sin(t), 0.030 * math.cos(t), -0.035) if off > 0 else None)

# A bank of them on his upper back, in a crust of wax over the mail.
BACK_SPAN = 1.25


def cape_back(u, s):
    return cape(np.asarray(0.5 + (PI + (np.asarray(u, float) - 0.5) * 2 * BACK_SPAN) / (2 * PI)) % 1.0, s, False)


BACK_RUNS = Drips(0.62, [(0.17, 0.085, 0.16), (0.41, 0.080, 0.35), (0.64, 0.070, 0.20), (0.85, 0.080, 0.33)])
add('back_wax', wax(cape_back, BACK_RUNS, 0.36, 0.013, np.array([0, 0, 1.40]), closed=False), BACK_RUNS.us(), WAX_VS, (190, 90), wax_paint(BACK_RUNS), cape_weights, closed=False, axis=lambda P: np.array([0, 0, 1.35]), ao=0.8)
for k, (deg, v, r, h, lit) in enumerate([(-148, 0.66, 0.040, 0.150, True), (176, 0.72, 0.045, 0.105, True), (146, 0.64, 0.037, 0.075, False)]):
    t = math.radians(deg)
    foot = np.reshape(cape(np.array(0.5 + t / (2 * PI)) % 1.0, np.array(v), False), 3) + np.array([0.022 * math.sin(t), -0.022 * math.cos(t), 0.0])
    candle(f'back{k}', foot, (0.10 * math.sin(t), -0.12 * math.cos(t), 1), r, h, lit, (0, 0, 0), 0.9, bc.rigid('spine'), root=(-0.02 * math.sin(t), 0.02 * math.cos(t), -0.05))

# ================================================================ the shoulders: a bell on each arm
# Along v: out of the crown, down over each lip (x along the arm, radius), and back up inside the mouth.
BIG = [(0.085, 0.001), (0.094, 0.080), (0.140, 0.148), (0.206, 0.190), (0.210, 0.164), (0.260, 0.182), (0.330, 0.232), (0.332, 0.204), (0.375, 0.222), (0.440, 0.286), (0.426, 0.258), (0.365, 0.190), (0.340, 0.001)]
SMALL = [(0.095, 0.001), (0.104, 0.070), (0.152, 0.130), (0.224, 0.168), (0.227, 0.144), (0.285, 0.168), (0.366, 0.228), (0.352, 0.202), (0.300, 0.140), (0.280, 0.001)]


TILT = math.radians(34)


def tilt(P, side):
    """The bells are made mouth-out along the arm, then tipped to sit half mouth-down on the shoulder: they follow only half the arm's swing."""
    x, z = side * P[..., 0] - 0.20, P[..., 2] - 1.52
    return xyz(side * (0.232 + x * math.cos(TILT) + z * math.sin(TILT)), P[..., 1], 1.525 - x * math.sin(TILT) + z * math.cos(TILT))


def bell_shape(x, r, ang, side):
    """Round the arm: `ang` 0 to the front, 90 up. It swells up (outward, once the arm hangs) and is flat below, against the ribs."""
    c, s = np.cos(ang), np.sin(ang)
    k = np.where(s > 0, 1.0, 0.66)
    return tilt(xyz(side * (x + 0.06 * r * s), -1.0 * r * c, 1.505 + 1.05 * k * r * s), side)


def bell(rows, side):
    f = profile([(i / (len(rows) - 1), *q) for i, q in enumerate(rows)])

    def fn(u, v, fine):
        x, r = f(v)
        if fine:
            ang = u * 2 * PI
            r = r + (r > 0.03) * (0.0045 * noise2(np.sin(ang) * 3 + side, np.cos(ang) * 3 + x * 18, 7) + 0.0018 * noise2(np.sin(ang) * 10, np.cos(ang) * 10 + x * 60, 8))
        return bell_shape(x, r, u * 2 * PI, side)
    return fn, f


def paint_bell(rows, side, base, trim, f):
    lips = [i / (len(rows) - 1) for i in range(1, len(rows) - 1) if rows[i][1] > rows[i - 1][1] and rows[i][1] > rows[i + 1][1]]
    step = 1 / (len(rows) - 1)

    def paint(u, v, P, N):
        # In play the arm hangs: light it as if up were halfway between its up and the neck.
        L = np.stack([N[..., 0] * 0.2, N[..., 1], np.clip(0.80 * N[..., 2] - 0.60 * side * N[..., 0], -1, 1)], -1)
        p = metal(Paint(u.shape, base), P, L, 1.1, 0.20)
        for i, l in enumerate(lips):
            band = (v > l - 0.62 * step) & (v < l + 0.12 * step)
            q = metal(Paint(u.shape, trim), P, L, 1.0, 0.08)
            q.put(~runes(u * (18 + 8 * i), (v - l + 0.62 * step) / (0.62 * step), 3 + i), SOOT, 0.45)
            p.put(band, q.c)
            p.put(np.abs(v - l + 0.68 * step) < 0.05 * step, SOOT, 0.8)
            p.put((v > l + 0.12 * step) & (v < l + 1.1 * step), SOOT, 0.55)
        rows_ = gauss(((u * 16) % 1) - 0.5, 0.10) * sum(gauss(v - l + 0.95 * step, 0.10 * step) for l in lips)
        p.put(np.clip(rows_, 0, 1), 0xb8b2a2, 0.8)
        # Runs of rust down from the lips.
        p.put(sm(0.3, 1.0, noise2(u * 34, v * 5, 21)), 0x5d3521, 0.35)
        # Quilted padding closes the mouth, a little way in.
        w = (v - lips[-1]) / step
        pad = Paint(u.shape, 0x7b7062)
        a, b = u * 14 + w * 1.5, u * 14 - w * 1.5
        seam = np.minimum(np.abs(a - np.round(a)), np.abs(b - np.round(b)))
        pad.mul(0.72 + 0.42 * sm(0.0, 0.30, seam)).put(seam < 0.035, 0x3d352c, 0.7)
        cloth(pad, P, 0.08)
        pad.mul(0.62 + 0.38 * sm(0.9, 1.9, w))
        p.put(w > 0.85, pad.c)
        return p.c
    return paint


def bell_weights(side):
    s = 'L' if side > 0 else 'R'
    return lambda p: {f'upperArm_{s}': 0.58, 'spine': 0.42}


bell_axis = lambda P: np.array([math.copysign(0.27, P[..., 0].mean()), 0, 1.47])
big, big_f = bell(BIG, -1)
small, small_f = bell(SMALL, 1)
add('bell_R', big, 18, len(BIG) - 1, (400, 230), paint_bell(BIG, -1, IRON, BRASS, big_f), bell_weights(-1), axis=bell_axis)
add('bell_L', small, 14, len(SMALL) - 1, (330, 180), paint_bell(SMALL, 1, IRON, BRASS, small_f), bell_weights(1), axis=bell_axis)


BIG_SOFT = [(0, 0.083, 0.001), (0.12, 0.094, 0.084), (0.30, 0.140, 0.152), (0.48, 0.208, 0.194), (0.75, 0.324, 0.232), (1.0, 0.430, 0.284)]
SMALL_SOFT = [(0, 0.093, 0.001), (0.12, 0.104, 0.074), (0.30, 0.152, 0.134), (0.55, 0.225, 0.172), (1.0, 0.362, 0.228)]


def bell_soft(rows, side):
    f = profile(rows)
    return lambda u, s: bell_shape(*f(s), u * 2 * PI, side), f


BIG_RUNS = Drips(0.42, [(0.060, 0.032, 0.40), (0.155, 0.028, 0.17), (0.250, 0.034, 0.54), (0.345, 0.028, 0.27), (0.440, 0.031, 0.42)])
add('bell_wax_R', wax(bell_soft(BIG_SOFT, -1)[0], BIG_RUNS, 0.30, 0.013, np.array([-0.26, 0, 1.48])),
    BIG_RUNS.us(), BELL_WAX_VS, (260, 130), wax_paint(BIG_RUNS), bell_weights(-1), ao=0.8)
SMALL_RUNS = Drips(0.40, [(0.085, 0.034, 0.24), (0.195, 0.036, 0.50), (0.305, 0.032, 0.16), (0.410, 0.035, 0.36)])
add('bell_wax_L', wax(bell_soft(SMALL_SOFT, 1)[0], SMALL_RUNS, 0.20, 0.012, np.array([0.26, 0, 1.48])),
    SMALL_RUNS.us(), BELL_WAX_VS, (200, 100), wax_paint(SMALL_RUNS), bell_weights(1), ao=0.8)

# Stubs that stand upright on the big one once the arm hangs.
def stub(name, side, x, y, way, r, h, lit, flame=0.9):
    # Its foot on the bell at `x` along the arm, leaning `way` (x, y, z) before the bell is tipped.
    f = profile(BIG_SOFT if side < 0 else SMALL_SOFT)
    s = np.linspace(0, 1, 200)
    top = 1.500 + 1.05 * math.sqrt(max(float(np.interp(x, f(s)[0], f(s)[1])) ** 2 - y * y, 0))
    foot = tilt(xyz(side * x, y, top), side)
    candle(name, foot, tilt(xyz(side * (x - way[0]), y + way[1], top + way[2]), side) - foot, r, h, lit, (0, 0, 0), flame, bell_weights(side))


stub('stub0', -1, 0.170, -0.040, (0.92, -0.05, 0.40), 0.048, 0.125, True)
stub('stub1', -1, 0.160, 0.085, (0.86, 0.10, 0.50), 0.041, 0.090, True)
stub('stub2', -1, 0.265, -0.075, (0.90, -0.10, 0.44), 0.040, 0.070, False)
stub('stub3', 1, 0.190, 0.010, (0.72, -0.10, 0.62), 0.043, 0.085, True)

# ================================================================ the arms: mail, and a flared gauntlet
SLEEVE = profile([(0.12, 0.068, 0.066), (0.24, 0.074, 0.072), (0.38, 0.068, 0.064), (0.48, 0.062, 0.062), (0.56, 0.064, 0.060), (0.66, 0.050, 0.050)])


def sleeve(u, v, fine):
    x = 0.12 + v * 0.54
    a, b = SLEEVE(x)
    ang = u * 2 * PI
    d = 0.004 * np.cos(x * 60) * sm(0.3, 0.45, x)
    if fine:
        d = d + 0.004 * noise2(x * 30 + 2 * np.sin(ang), 3 * np.cos(ang), 4)
    return xyz(x, (a + d) * np.cos(ang), 1.52 + (b + d) * np.sin(ang))


add('sleeve', sleeve, 10, [0, 0.35, 0.60, 0.70, 0.80, 1.0], (150, 200), lambda u, v, P, N: mail(Paint(u.shape, 0x6e7074), P, u * 25, P[..., 0] / 0.0165).c, arm_weights, mirror=True)


# Along v: from the wrist up its outside to the flared mouth, then back in.
CUFF = [(0.782, 0.044), (0.765, 0.048), (0.700, 0.056), (0.625, 0.074), (0.560, 0.102), (0.552, 0.102), (0.560, 0.092), (0.640, 0.052)]
cuff_f = profile([(i / 7, *q) for i, q in enumerate(CUFF)])


def cuff(u, v, fine):
    x, r = cuff_f(v)
    ang = u * 2 * PI
    s = np.sin(ang)
    if fine:
        r = r + 0.003 * noise2(np.sin(ang) * 3, np.cos(ang) * 3 + x * 24, 9)
    return xyz(x - 0.030 * sm(0.70, 0.56, x) * s, r * 0.95 * np.cos(ang), 1.524 + r * s)


def paint_cuff(u, v, P, N):
    p = metal(Paint(u.shape, IRON), P, N, 1.1, 0.20)
    band = (v > 0.47) & (v < 0.62)
    q = metal(Paint(u.shape, BRASS), P, N, 1.0, 0.08)
    q.put(~runes(u * 15, (v - 0.47) / 0.15, 5), SOOT, 0.45)
    p.put(band, q.c)
    p.put(np.abs(v - 0.462) < 0.008, SOOT, 0.8)
    for k in (0.10, 0.24):
        p.put(np.abs(v - k) < 0.010, SOOT, 0.8)
        p.put(np.abs(v - k - 0.022) < 0.010, 0xb0b0ac, 0.6)
    p.put(np.abs(np.abs((u - 0.25 + 0.5) % 1 - 0.5) - 0.16) < 0.006, SOOT, 0.6 )
    p.put(v > 0.80, 0x15110f)
    return p.c


add('cuff', cuff, 10, [0, 0.2, 0.43, 0.57, 0.71, 0.86, 1.0], (170, 130), paint_cuff, lambda p: bc.blend({'forearm_L': 1}, {'hand_L': 1}, bc.smooth(0.755, 0.79, p.x)), mirror=True)


def paint_hand(u, v, P, N):
    p = metal(Paint(u.shape, 0x70737a), P, N, 1.0, 0.16)
    lame = (v * 5.0) % 1.0
    p.put(sm(0.16, 0.04, lame), SOOT, 0.85)
    p.put(gauss(lame - 0.28, 0.08), 0xc4c4be, 0.45)
    return p.c


M.hands(paint_hand, size=1.32, segs=4)

# ================================================================ greaves and sabatons


def paint_greave(u, v, P, N):
    p = metal(Paint(u.shape, 0x4a4d53), P, N, 1.0, 0.30)
    for z in (0.10, 0.145, 0.40):
        p.put(np.abs(P[..., 2] - z) < 0.004, SOOT, 0.8)
        p.put(np.abs(P[..., 2] - z - 0.008) < 0.004, 0xa9a9a4, 0.6)
    p.put(np.abs(P[..., 2] - 0.375) < 0.016, BRASS, 0.8)
    return dirt(p, P, 0.34, alpha=0.7).c


add('greave', tube([(0.1, 0.006, 0.045), (0.1, 0.006, 0.12), (0.1, 0.012, 0.28), (0.1, 0.000, 0.44)], [(0.054, 0.060), (0.050, 0.058), (0.068, 0.072), (0.054, 0.056)], (0, 1, 0)),
    10, 3, (130, 130), paint_greave, bc.leg_weights, mirror=True)


def paint_sabaton(u, v, P, N):
    p = metal(Paint(u.shape, 0x505359), P, N, 1.0, 0.24)
    lame = (v * 7.5 + 0.10 * np.sin(u * 2 * PI) ** 2) % 1.0
    p.put(sm(0.15, 0.04, lame), SOOT, 0.85)
    p.put(gauss(lame - 0.27, 0.09), 0xb9b9b4, 0.5)
    p.put(P[..., 2] < 0.015, SOOT)
    return dirt(p, P, 0.15, alpha=0.7).c


M.feet(paint_sabaton, width=1.42, length=1.06, height=1.22, size=(130, 100))

# ================================================================ the penitent's chains


def chain_paint(n):
    """Links on a tube along u: flat ones and edge-on ones in turn. v goes round the tube."""
    def paint(u, v, P, N):
        s = u * n
        x = (s - np.floor(s)) * 2 - 1
        flat = np.floor(s).astype(int) % 2 == 0
        y = np.abs(((v + 0.25) * 2) % 1.0 - 0.5) * 2  # 0 at the middle of the front
        y = np.where(True, y, y)
        hoop = gauss(np.hypot(x * 0.85, y * 1.15) - 0.72, 0.24)
        pin = sm(0.42, 0.16, y) * sm(1.15, 0.9, np.abs(x))
        near = sm(0.45, 0.2, y) * sm(0.62, 0.8, np.abs(x))
        k = np.where(flat, np.maximum(hoop, near), pin)
        p = metal(Paint(u.shape, 0x8b8a88), P, N, 0.8, 0.22)
        return p.put(1 - np.clip(k * 1.3, 0, 1), 0x191512, 0.88).c
    return paint


def loop(z_of_t, off, r, wob=0.0):
    """A chain lying round the trunk at height z(t)."""
    def fn(u, v, fine):
        t = turn(u)
        a = v * 2 * PI
        z = z_of_t(t) + 0.004 * np.sin(9 * t) * wob
        P = trunk(t, z, off + r * 0.8 * np.sin(a))
        P[..., 2] = P[..., 2] + r * np.cos(a)
        return P
    return fn


axis_ring = lambda off: (lambda P: P * np.array([0.88, 0.88, 1]))
add('chain_low', loop(lambda t: 1.112 - 0.016 * np.cos(t) + 0.010 * np.sin(t), 0.029, 0.0230, 1), 20, 4, (420, 44), chain_paint(30), robe_weights, axis=axis_ring(0))
add('chain_cross', loop(lambda t: 1.290 - 0.150 * np.sin(t + 0.25), 0.029, 0.0170, 0), 20, 4, (420, 40), chain_paint(38), robe_weights, axis=axis_ring(0))


def pinned(x, y, z):
    """Hung things go as one piece, with the cloth at the point they hang on."""
    return lambda p: robe_weights(Vector((x, y, z)))


def link(name, c, h, turned, w):
    def fn(u, v, fine):
        a, b = u * 2 * PI, v * 2 * PI
        r = 0.0052
        q = 0.0125 + r * np.cos(b)
        x, z, y = q * np.cos(a), (q + h) * np.sin(a), r * np.sin(b)
        return xyz(c[0] + (y if turned else x), c[1] + (x if turned else y), c[2] + z)
    ax = lambda P: np.array(c) + (P - np.array(c)) * 0.0 + 0
    def mid(P):
        d = P - np.array(c)
        k = np.linalg.norm(d, axis=-1, keepdims=True)
        return np.array(c) + d / np.maximum(k, 1e-9) * np.minimum(k, 0.0125 + h * 0.6)
    add(name, fn, 6, 3, (30, 16), lambda u, v, P, N: metal(Paint(u.shape, 0x8b8a88), P, N, 1.0, 0.15).c, w, axis=mid, ao=0.8)


def block(centre, half, tilt=0.0, bevel=0.88):
    """A squared box with a bevelled front to -Y. Even in u round its edge, so what is painted on it is not pulled about."""
    c, s = math.cos(tilt), math.sin(tilt)

    def fn(u, v, fine):
        at = np.linspace(0, 1, 9)
        x, z = np.interp(u, at, [1, 1, 0, -1, -1, -1, 0, 1, 1]), np.interp(u, at, [0, 1, 1, 1, 0, -1, -1, -1, 0])
        k, y = np.interp(v, BLOCK_V, [0.96, 1, bevel, 0.001]), np.interp(v, BLOCK_V, [1, -0.65, -1, -1])
        x, y, z = half[0] * k * x, half[1] * y, half[2] * k * z
        return xyz(centre[0] + c * x - s * y, centre[1] + s * x + c * y, centre[2] + z)

    return fn


BLOCK_V = [0, 0.35, 0.5, 1.0]


def face(centre, half, tilt=0.0, bevel=0.88):
    """The flat front of a `block`, as a plain rectangle: small figures painted on the block's own fan of triangles would come out twisted."""
    c, s = math.cos(tilt), math.sin(tilt)

    def fn(u, v, fine):
        x, y, z = half[0] * bevel * (2 * u - 1), -half[1] - 0.0012, half[2] * bevel * (2 * v - 1)
        return xyz(centre[0] + c * x - s * y, centre[1] + s * x + c * y, centre[2] + z)

    return fn


# The padlock in front, shackle through both chains.
LOCK = (-0.012, -0.212, 1.035)


def paint_lock(u, v, P, N):
    p = metal(Paint(u.shape, BRASS), P, N, 1.0, 0.18)
    x, z = P[..., 0] - LOCK[0], P[..., 2] - LOCK[2]
    q = np.maximum(np.abs(x) / 0.036, np.abs(z) / 0.040)
    p.put((q > 0.78) & (q < 0.84), SOOT, 0.7)
    p.put((np.hypot(x, z - 0.006) < 0.0085) | ((np.abs(x) < 0.0035 - 0.1 * (z + 0.01)) & (z < 0.006) & (z > -0.020)), SOOT)
    return p.c


w_lock = pinned(0, -0.18, 1.04)
add('lock', block(LOCK, (0.036, 0.018, 0.040)), 8, BLOCK_V, (60, 36), paint_lock, w_lock)
add('lock_face', face(LOCK, (0.036, 0.018, 0.040)), 1, 1, (44, 48), paint_lock, w_lock, closed=False, axis=lambda P: np.array(LOCK))
add('shackle', tube([(LOCK[0] - 0.021, LOCK[1], 1.060), (LOCK[0] - 0.021, LOCK[1] - 0.004, 1.100), (LOCK[0], LOCK[1] - 0.006, 1.124), (LOCK[0] + 0.021, LOCK[1] - 0.004, 1.100), (LOCK[0] + 0.021, LOCK[1], 1.060)],
                    [(0.0068, 0.0068)] * 5, (0, 1, 0)), 5, 6, (20, 50), lambda u, v, P, N: metal(Paint(u.shape, 0x8b8a88), P, N, 1, 0.2).c, w_lock)

# The prayer book on its chain, at his left hip.
BOOK = np.array([0.196, -0.196, 0.900])
B_TILT = math.radians(38)
w_book = pinned(0.17, -0.17, 0.90)


def paint_book(u, v, P, N):
    d = P - BOOK
    x = d[..., 0] * math.cos(B_TILT) + d[..., 1] * math.sin(B_TILT)
    z = d[..., 2]
    y = -d[..., 0] * math.sin(B_TILT) + d[..., 1] * math.cos(B_TILT)
    p = leather(Paint(u.shape, 0x6b2f22), P)
    ax, az = np.abs(x) / 0.054, np.abs(z) / 0.070
    pages = ((ax > 0.93) & (x > 0) | (az > 0.93)) & (np.abs(y) < 0.017)
    p.put(pages, PARCHMENT).put(pages & ((y * 700) % 1 < 0.4), 0x8b744d, 0.8)
    front = y < -0.015
    brass = front & ((ax + az > 1.62) | ((np.abs(x) < 0.0055) & (az < 0.55)) | ((np.abs(z - 0.012) < 0.0055) & (ax < 0.50)))
    p.put(front & (np.abs(np.maximum(ax, az) - 0.80) < 0.03), 0x35150f, 0.8)
    return p.put(brass, metal(Paint(u.shape, BRASS_LIGHT), P, N, 0.8, 0.0).c).c


add('book', block(BOOK, (0.054, 0.026, 0.070), B_TILT, 0.94), 8, BLOCK_V, (80, 50), paint_book, w_book)
add('book_face', face(BOOK, (0.054, 0.026, 0.070), B_TILT, 0.94), 1, 1, (64, 84), paint_book, w_book, closed=False, axis=lambda P: BOOK)
for i, (z, turned) in enumerate(((1.060, True), (1.022, False), (0.984, True))):
    link(f'link{i}', (0.180 + 0.004 * i, -0.176 - 0.006 * i, z), 0.009, turned, w_book)

# ================================================================ parchments, fixed with wax seals


def scroll(name, base, seal_at, w, h, seed):
    """A strip lying on `base(a, b)` (a across, b down, in metres), curled at its lower end."""
    fn_base, weights = base

    def fn(u, v, fine):
        a, b = (u - 0.5) * w * (1 - 0.12 * np.sin(v * 5 + seed)), v * h
        off = 0.015 + 0.018 * sm(0.65, 1.0, v) * (1 + 0.5 * np.sin(u * 5 + seed)) + (0.002 * noise2(u * 6, v * 9, seed) if fine else 0)
        return fn_base(a + 0.10 * b * math.sin(seed), b, off)

    def paint(u, v, P, N):
        p = Paint(u.shape, PARCHMENT)
        line = (np.abs(((v - 0.16) * 11) % 1 - 0.5) < 0.17) & (v > 0.20) & (v < 0.86) & (np.abs(u - 0.5) < 0.34)
        p.put(line & (noise2(u * 26, np.floor((v - 0.16) * 11) * 3.3, seed) > -0.35), 0x3a2a1c, 0.85)
        p.mul(1 + 0.10 * noise(P, 40))
        p.put(sm(0.36, 0.5, np.abs(u - 0.5) + 0.05 * noise(P, 90)) , 0x7f6338, 0.7)
        return p.put(sm(0.86, 1.0, v + 0.05 * noise(P, 90)), 0x7f6338, 0.8).c

    add(name, fn, 3, 4, (46, 80), paint, weights, closed=False, axis=lambda P: P - (fn_base(0, 0, 1.0) - fn_base(0, 0, 0.0)), ao=0.6)
    c, d = (np.reshape(q, 3) for q in (fn_base(0.0, 0.010, 0.012), fn_base(0.0, 0.010, 1.0) - fn_base(0.0, 0.010, 0.0)))
    d = d / np.linalg.norm(d)
    add(name + '_seal', tube([c, c + d * 0.006, c + d * 0.011, c + d * 0.009], [(0.024, 0.025), (0.026, 0.023), (0.017, 0.017), (0.001, 0.001)], (0.1, 0.2, 1), ridges=0.10, n_ridges=5), 8, [0, 0.4, 0.75, 1], (34, 24),
        lambda u, v, P, N: Paint(u.shape, SEAL).put(sm(0.8, 0.55, v), 0x8f2c22, 0.6).put((v > 0.86) & (np.abs(np.sin(u * 4 * PI)) < 0.35), 0x3c0f0d, 0.8).c, weights, ao=0.5)


def on_coat(t0, z0):
    surface = coat(0)

    def f(a, b, off):
        z = z0 - np.asarray(b, float)
        t = t0 + np.asarray(a, float) / 0.21
        u = (t / SPREAD(z) + 1) / 2
        P = surface(u, (z - Z0) / (Z1 - Z0), False)
        return P + np.stack(np.broadcast_arrays(np.sin(t), -np.cos(t), 0 * t), -1) * np.asarray(off, float)[..., None]
    return f, robe_weights


scroll('scroll_skirt', on_coat(-0.62, 0.985), None, 0.070, 0.190, 1.0)
scroll('scroll_chest', on_coat(0.66, 1.385), None, 0.058, 0.150, 3.4)

result = M.finish()
