"""
The toolkit of the painted Body models (art/build_<body>.py): how to use it is in .claude/skills/body-model-painted/SKILL.md.

Every piece of a model is a parametric surface P(u, v). It is sampled coarsely for the game's mesh and at every texel for the
texture, so folds, strands and wrinkles far finer than the triangles (and the ray-cast ambient occlusion between the pieces) are
baked into one painted atlas. Mirrored pieces (sleeves, hands, boots) share their texels.

    from painted_body import *
    M = Model('goblin')
    M.add('belt', fn, us, vs, (w, h), paint, weights, ...)
    result = M.finish()

A build script takes `--save` (write art/<name>.blend and public/models/<name>.glb), `--out DIR` (write only DIR/<name>.glb, for a
preview) and `--no-ao` (skip the slow ambient occlusion). Needs `pip install bpy numpy scipy`.

Rest pose and axes as in body_common.py: facing -Y, left on +X, T-pose, metres.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.ndimage import gaussian_filter, map_coordinates, spline_filter, zoom

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import body_common as bc  # noqa: E402

ATLAS = 1024
SUPER = 2  # painted this many times larger, then box-filtered down
PAD = 3  # texels of border round each piece's rectangle
PI = math.pi

# ---------------------------------------------------------------- small maths


def sm(e0, e1, x):
    """Smoothstep: 0 at e0, 1 at e1 (which may be the smaller)."""
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def gauss(x, w):
    return np.exp(-(x / w) ** 2)


def xyz(x, y, z):
    return np.stack(np.broadcast_arrays(x, y, z), -1).astype(float)


def profile(rows):
    """Rows of (t, a, b, ...) as a smooth function t -> [a, b, ...], never overshooting the rows."""
    rows = sorted(rows)
    f = PchipInterpolator([r[0] for r in rows], np.array([r[1:] for r in rows], float))
    return lambda t: np.moveaxis(f(np.clip(t, rows[0][0], rows[-1][0])), -1, 0)


VOLUME = gaussian_filter(np.random.default_rng(7).random((48, 48, 48)), 0.8, mode='wrap')
VOLUME = spline_filter((VOLUME - VOLUME.mean()) / (VOLUME.std() * 2.5), mode='grid-wrap')


def noise(P, freq):
    """Smooth noise of about -1..1 at the points P (any shape, last axis 3); `freq` is lumps per metre."""
    q = np.moveaxis(np.asarray(P, float) * freq, -1, 0)
    return map_coordinates(VOLUME, q % 48, order=3, mode='grid-wrap', prefilter=False)


def noise2(a, b, seed=0.0):
    return noise(xyz(a, b, seed), 1.0)


def fbm(P, freq, octaves=3):
    """Noise at `freq` with finer noise on it."""
    return sum(noise(P, freq * 2.1 ** k) * 0.55 ** k for k in range(octaves))


def rgb(h):
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255.0


def ring(theta, rx, ry, y0, z):
    """A point round the body: theta 0 in front, +pi/2 on its left."""
    return xyz(rx * np.sin(theta), y0 - ry * np.cos(theta), z)


def turn(u):
    """u 0..1 as an angle for `ring`: 0.5 is the front, the seam is behind."""
    return (u - 0.5) * 2 * PI


# ---------------------------------------------------------------- paint


class Paint:
    """A piece's colours: a base, then layers put over it by mask. `c` is the array."""

    def __init__(self, shape, base):
        self.c = np.zeros(shape + (3,)) + rgb(base)

    def put(self, mask, colour, alpha=1.0):
        a = np.broadcast_to(np.asarray(mask, float) * alpha, self.c.shape[:2])[..., None]
        self.c = self.c * (1 - a) + (rgb(colour) if np.isscalar(colour) else colour) * a
        return self

    def mul(self, k):
        self.c = self.c * np.asarray(k)[..., None]
        return self


# Team-coloured cloth is painted in light greys, which the game multiplies by the colour.
TEAM, TEAM_DARK, TEAM_LIGHT = 0xc4c4c4, 0x6c6c6c, 0xffffff


def cloth(p, P, amount=0.05, freq=110):
    """Woven wool: a fine thread and slow blotches of wear."""
    weave = noise(P, freq) * 0.6 + noise(P * np.array([1, 1, 0.12]), 260) * 0.6
    return p.mul(1 + amount * weave + 0.07 * noise(P, 9))


def leather(p, P, amount=1.0):
    """Hide: broad stains, a fine grain and pale scuffs."""
    p.mul(1 + amount * (0.16 * noise(P, 60) + 0.10 * noise(P, 220)))
    return p.put(sm(0.75, 1.1, noise(P, 34) + 0.5 * noise(P, 140)), 0xa88a68, 0.28 * amount)


def metal(p, P, N, shine=1.0, rust=0.0, dents=1.0):
    """
    Plate, on the base colour given: the sky, horizon and ground it mirrors painted in by where the surface faces, a hammered
    unevenness, fine scratches, and `rust` (0..1) in patches. (The game draws every painted Body matte, so the sheen is paint.)
    """
    up = N[..., 2] + 0.10 * dents * noise(P, 45) + 0.25 * N[..., 0]
    sheen = 0.60 + 0.20 * sm(-0.9, -0.1, up) + 0.55 * gauss(up - 0.42, 0.20) - 0.22 * gauss(up - 0.10, 0.12) + 0.25 * sm(0.6, 1.0, up)
    p.mul(1 + shine * (sheen - 0.92))
    p.mul(1 + 0.05 * noise(P, 25) + 0.05 * noise(P * np.array([1, 1, 0.1]), 420))
    p.put(noise(P * np.array([0.25, 1, 1.6]), 210) > 1.05, 0xffffff, 0.22 * shine)
    if rust:
        r = sm(0.75 - rust, 1.15 - rust, 0.6 * noise(P, 16) + 0.5 * noise(P, 70))
        p.put(r, 0x6e4026, 0.75).put(r * sm(0.2, 0.9, noise(P, 190)), 0xa5633a, 0.6)
    return p


def skin(p, P, amount=1.0, blotch=0xb9604f):
    """Skin: mottling, pores and a flush of `blotch`."""
    p.mul(1 + amount * (0.05 * noise(P, 60) + 0.04 * noise(P, 220)))
    return p.put(sm(0.3, 1.2, noise(P, 22)), blotch, 0.16 * amount)


def fur(p, P, along=(0, 0, 1), light=0xffffff, dark=0x000000, amount=1.0, freq=200):
    """Short fur whose hairs lie `along` a direction: streaks of light and dark in soft clumps."""
    a = np.asarray(along, float) / np.linalg.norm(along)
    Q = P - 0.86 * (P @ a)[..., None] * a
    s = 0.7 * noise(Q, freq) + 0.45 * noise(Q, freq * 2.3) + 0.5 * noise(P, 38)
    p.put(sm(0.0, -1.0, s), dark, 0.42 * amount)
    return p.put(sm(0.15, 1.1, s), light, 0.40 * amount)


def strand_noise(u, v, n=60, seed=0.0):
    """Hair strands running along v, `n` across the piece: about -1..1."""
    wave = 1.6 * np.sin(v * 9 + seed) + 0.8 * np.sin(v * 23 + 2 * seed)
    return 0.6 * noise2(u * n + wave, v * 2.5, seed) + 0.5 * noise2(u * n * 3 + 2 * wave, v * 5, seed + 9)


def hair(shape, u, v, base, dark, light, n=60, seed=0.0):
    """A Paint of hair in three tones, its strands along v."""
    s = strand_noise(u, v, n, seed)
    p = Paint(shape, base)
    p.put(sm(0.0, -0.8, s), dark, 0.75)
    return p.put(sm(0.05, 0.8, s), light, 0.85)


def strands(base, dark, light, seed, n=60, root=0.0, grey=0.0):
    """A paint function of hair: `root` darkens the start (v 0), `grey` all of it."""
    def paint(u, v, P, N):
        p = hair(u.shape, u, v, base, dark, light, n, seed)
        return p.put(sm(0.35, 0.0, v), dark, root).put(1.0, dark, grey).c
    return paint


def scales(a, b):
    """
    Overlapping scales: `a` counts them across, `b` the rows (rising the way they overlap toward). Returns (edge 0..1: the dark line
    round each, crown 0..1: high in the middle of each, id: a random 0..1 per scale).
    """
    best_e, best_c, best_i = None, None, None
    row = np.floor(b)
    for k in (1, 0):  # the row above first, then this one over it
        r = row + k
        x = a + 0.5 * (r % 2)
        cx = np.floor(x) + 0.5
        dx, dy = (x - cx) * 2, b - r
        d = np.sqrt(np.clip(dx * 0.95, -1.2, 1.2) ** 2 + (np.clip(dy - 0.55, None, 0) * 1.7 + np.clip(dy - 0.55, 0, None) * 0.0) ** 2)
        inside = (d < 1.0) & (dy > -0.05)
        i = np.modf(np.abs(np.sin(cx * 127.1 + r * 311.7) * 43758.5))[0]
        e, c = sm(0.72, 0.98, d), sm(1.0, 0.0, d)
        if best_e is None:
            best_e, best_c, best_i = e, c, i
        else:
            best_e, best_c, best_i = np.where(inside, e, best_e), np.where(inside, c, best_c), np.where(inside, i, best_i)
    return best_e, best_c, best_i


def dirt(p, P, top=0.30, colour=0x54473a, alpha=0.6):
    """Mud and wear up from the ground to about `top` metres."""
    return p.put(sm(top, 0.0, P[..., 2] + 0.09 * noise(P, 14) + 0.05 * noise(P, 60)), colour, alpha)


def runes(s, t, seed=0):
    """A band of angular embroidery: `s` counts the figures along it, `t` runs 0..1 across it. A 0..1 mask."""
    c = np.floor(s)
    x = (s - c) * 2 - 1
    y = t * 2 - 1
    kind = (c.astype(int) * 7 + seed) % 3
    dia = np.abs(np.abs(x) + np.abs(y) * 0.8 - 0.55) < 0.13
    zig = np.abs(np.abs(x) * 1.1 - 0.55 - y * 0.45) < 0.13
    bar = (np.abs(np.abs(x) - 0.3) < 0.1) | (np.abs(y - x * 0.8) < 0.14)
    inside = (np.abs(x) < 0.8) & (np.abs(y) < 0.72)
    return np.where(kind == 0, dia, np.where(kind == 1, zig, bar)) & inside


def vine(s, t):
    """A band of scrolling vine with a leaf in each bend (`s`, `t` as `runes`): softer and richer than the runes. A mask."""
    y = t * 2 - 1
    x = s - np.floor(s)
    stem = np.abs(y - 0.55 * np.sin(2 * PI * s)) < 0.17
    leaf = lambda cx, cy, d: ((x - cx) * 2.6) ** 2 + ((y - cy) * 1.25 + d * (x - cx) * 1.6) ** 2 < 0.17
    return (stem | leaf(0.25, -0.35, 1) | leaf(0.75, 0.35, 1)) & (np.abs(y) < 0.9)


def knot(s, t):
    """A band of two-strand braid (`s`, `t` as `runes`). A mask."""
    y = t * 2 - 1
    a, b = np.abs(y - 0.6 * np.sin(2 * PI * s)) < 0.2, np.abs(y + 0.6 * np.sin(2 * PI * s)) < 0.2
    over = np.floor(s * 2) % 2 < 1
    halo = np.where(over, np.abs(y - 0.6 * np.sin(2 * PI * s)) < 0.34, np.abs(y + 0.6 * np.sin(2 * PI * s)) < 0.34)
    return np.where(over, a | (b & ~halo), b | (a & ~halo)) & (np.abs(y) < 0.9)


def stitches(s, off, width, fill=0.55):
    """A line of stitches: `s` counts them along it, `off` is the distance from the line. A mask."""
    return (np.abs(off) < width) & ((s - np.floor(s)) < fill)


def paint_eyes(p, P, eye, size=(0.0122, 0.0062), iris=0x6f97ad, rim=0x35505f, white=0xeae4da, lid=0x3d241d, look=0.0, pupil='round', tilt=0.0, open_=1.0, glow=False, front=None):
    """
    Two eyes at (+-eye[0], eye[1]) (x, z) painted on the front of a head: `size` half width and height, `tilt` raises the outer corners
    (radians), `open_` 0..1 how far the lids are open, `look` moves both irises to the character's left (m), `pupil` 'round', 'slit' or None,
    `glow` leaves the lid line out.
    """
    front = (P[..., 1] < -0.02) if front is None else front
    side = np.where(P[..., 0] < 0, -1.0, 1.0)
    dx, dz = np.abs(P[..., 0]) - eye[0], P[..., 2] - eye[1]
    ex = (dx * math.cos(tilt) + dz * math.sin(tilt)) / size[0]
    ez = (dz * math.cos(tilt) - dx * math.sin(tilt)) / size[1]
    top, low = open_ * (1 - 0.85 * ex ** 2), 1 - 0.85 * ex ** 2
    lens = front & (ez < top) & (ez > -low) & (np.abs(ex) < 1.08)
    p.put(lens, white)
    r = min(size[0] * 0.62, size[1] * 0.95)
    ix, iz = dx - side * look, dz - 0.0006
    ir = np.hypot(ix, iz) / r
    p.put(lens & (ir < 1), rim)
    p.put(lens & (ir < 0.80), iris)
    if pupil == 'round':
        p.put(lens & (ir < 0.42), 0x0d0f12)
    elif pupil == 'slit':
        p.put(lens & (np.abs(ix) < 0.20 * r * (1 - np.clip(np.abs(iz) / (r * 1.1), 0, 1) ** 2)), 0x0d0f12)
    p.put(lens & (np.hypot(ix * side - 0.26 * r, iz - 0.36 * r) < 0.23 * r), 0xffffff)
    if not glow:
        p.put(front & (np.abs(ez - top) < 0.22) & (np.abs(ex) < 1.12), lid, 0.95)
        p.put(front & (np.abs(ez + low) < 0.14) & (np.abs(ex) < 1.0), lid, 0.5)
    return p


# ---------------------------------------------------------------- surfaces: each returns fn(u, v, fine) -> points


def tube(path, radii, ref, ridges=0.0, n_ridges=5, seed=0.0, sup=2.0):
    """A tube along `path` (points), its `radii` (across, toward `ref`) given at the same points; `ridges` groove it lengthwise."""
    t = np.linspace(0, 1, len(path))
    c = CubicSpline(t, np.array(path, float))
    r = PchipInterpolator(t, np.array(radii, float))
    ref = np.array(ref, float)

    def fn(u, v, fine):
        a = c(v, 1)
        a = a / np.linalg.norm(a, axis=-1, keepdims=True)
        w = ref - a * (a @ ref)[..., None]
        w = w / np.linalg.norm(w, axis=-1, keepdims=True)
        s = np.cross(w, a)
        ang = u * 2 * PI
        k = 1.0
        if ridges:
            k = 1 + ridges * np.cos(ang * n_ridges + 2.5 * np.sin(v * 5 + seed)) * np.sin(PI * np.clip(v * 1.2, 0, 1))
            if fine:
                k = k + 0.10 * noise2(u * 40 + 1.5 * np.sin(v * 7 + seed), v * 3, seed + 3)
        cs, sn = np.cos(ang), np.sin(ang)
        q = (np.abs(cs) ** sup + np.abs(sn) ** sup) ** (-1 / sup)
        rr = r(v)
        return c(v) + s * (rr[..., 0] * cs * q * k)[..., None] + w * (rr[..., 1] * sn * q * k)[..., None]

    return fn


def slab(centre, half, power=4.0, tilt=0.0):
    """A rounded box with its front to -Y, turned `tilt` about the upright; v runs from its middle at the back to its middle in front."""
    c, s = math.cos(tilt), math.sin(tilt)

    def fn(u, v, fine):
        a, b = u * 2 * PI, (v - 0.5) * PI
        f = lambda x, e=2 / power: np.sign(x) * np.abs(x) ** e
        x = half[0] * f(np.cos(b)) * f(np.cos(a))
        z = half[2] * f(np.cos(b)) * f(np.sin(a))
        y = -half[1] * f(np.sin(b))
        return xyz(centre[0] + c * x - s * y, centre[1] + s * x + c * y, centre[2] + z)

    return fn


SLAB_V = [0.25, 0.5, 0.72, 1.0]  # `vs` for a small slab: its unseen back left out


def patch(rows, round_=False):
    """
    A smooth sheet through a grid of control points: `rows[i][j]` is the point at v = i / (n - 1), u = j / (m - 1). `round_`: u wraps
    (give the last point of each row equal to its first). For mantles, collars, pauldrons, flaps, wings.
    """
    G = np.array(rows, float)
    n, m = G.shape[:2]
    along_u = CubicSpline(np.linspace(0, 1, m), G, axis=1, bc_type='periodic' if round_ else 'not-a-knot' if m > 3 else 'natural')
    tv = np.linspace(0, 1, n)
    # Lagrange weights of the rows as splines, so a whole array of (u, v) evaluates at once.
    basis = CubicSpline(tv, np.eye(n), bc_type='not-a-knot' if n > 3 else 'natural')

    def fn(u, v, fine):
        c = np.moveaxis(along_u(u), 0, -2)  # (..., rows, 3)
        return (c * basis(v)[..., None]).sum(-2)

    return fn


def displaced(fn, d, e=4e-3, closed=True):
    """`fn` with `d(u, v, P, fine)` metres added along its own normal (either sense: check which way is out)."""
    wrap = (lambda x: x % 1.0) if closed else (lambda x: np.clip(x, 0, 1))

    def out(u, v, fine):
        P = fn(u, v, fine)
        vv = np.clip(v, 0.004, 0.996)
        du = fn(wrap(u + e), vv, False) - fn(wrap(u - e), vv, False)
        dv = fn(u, np.clip(vv + e, 0, 1), False) - fn(u, np.clip(vv - e, 0, 1), False)
        n = np.cross(du, dv)
        n = n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-12)
        return P + n * np.asarray(d(u, v, P, fine))[..., None]

    return out


def face_angle(u):
    """Columns crowd toward the front, where the face is."""
    t = turn(u)
    return t - 0.80 * np.sin(t) + 0.06 * np.sin(2 * t)


def skull(rows, relief, z0=1.56, z1=1.785, angle=face_angle):
    """
    A head: `rows` of (z: half width, front depth, back depth), and `relief(ax, z, front, fine)` metres the face stands out by at |x| `ax`
    and height `z` (nose, sockets, brows, cheeks; `front` is 1 in front, 0 behind). v runs z0..z1.
    """
    prof = profile(rows)

    def fn(u, v, fine):
        z = z0 + v * (z1 - z0)
        t = angle(u)
        w, f, b = prof(z)
        x = w * np.sin(t)
        y = -np.where(np.cos(t) > 0, f, b) * np.cos(t)
        front = sm(0.0, 0.5, np.cos(t))
        d = relief(np.abs(x), z, front, fine)
        return xyz(x * (1 + 0.15 * d * front), y - d * front, z)

    return fn


# ---------------------------------------------------------------- weights (see also body_common: trunk, drape, leg, foot)


def falling(lo, hi):
    """Hair on the head at `hi` and above, lying on the chest and back at `lo` and below."""
    return lambda p: (lambda h: {'head': h, 'spine': 1 - h})(bc.smooth(lo, hi, p.z))


def arm_weights(p):
    """A left sleeve or bare arm: upper arm and forearm, a little of the chest at the shoulder."""
    fore = bc.smooth(0.44, 0.56, p.x)
    w = {'upperArm_L': 1 - fore, 'forearm_L': fore}
    return bc.blend(w, {'spine': 1}, bc.smooth(0.21, 0.12, p.x) * 0.7)


def wrist_weights(p):
    return bc.blend({'forearm_L': 1}, {'hand_L': 1}, bc.smooth(0.73, 0.79, p.x))


def mantle_weights(p):
    """A mantle over both shoulders: it goes with the arms at its sides, and with the chest and neck in the middle."""
    side = 'L' if p.x > 0 else 'R'
    arm = bc.smooth(0.10, 0.24, abs(p.x)) * 0.92
    return bc.blend(bc.trunk_weights(p, neck=(1.585, 1.68)), {f'upperArm_{side}': 1}, arm)


def robe_weights(p):
    """A coat or robe: hanging cloth below the waist, the trunk above."""
    return bc.drape_weights(p) if p.z < 1.10 else bc.trunk_weights(p)


# ---------------------------------------------------------------- the model


class Piece:
    """
    A surface `fn(u, v, fine)` over the unit square, sampled at `us` x `vs` for the mesh. `paint(u, v, P, N)` gives its
    colours, `weights(p)` a vertex's bones. `size` is its rectangle in the atlas (texels), `closed` whether u wraps round,
    `mirror` whether the right side gets a copy, `team` whether it is drawn in the Team colour. `axis(P)`: the inside
    its faces point away from (default: the middle of each ring).
    """

    def __init__(self, name, fn, us, vs, size, paint, weights, closed=True, mirror=False, team=False, axis=None, ao=1.0, bump=1.0):
        self.name, self.fn, self.size, self.paint, self.weights = name, fn, size, paint, weights
        self.us = np.linspace(0, 1, us + 1) if np.isscalar(us) else np.asarray(us, float)
        self.vs = np.linspace(0, 1, vs + 1) if np.isscalar(vs) else np.asarray(vs, float)
        self.closed, self.mirror, self.team, self.ao, self.bump = closed, mirror, team, ao, bump
        self.sign = 1.0
        u, v = np.meshgrid(np.linspace(0, 1, 41), np.linspace(0, 1, 41))
        P = fn(u, v, False)
        centre = axis(P) if axis else P[:, :-1].mean(1, keepdims=True)
        if (self.normals(u, v, False) * (P - centre)).sum(-1).mean() < 0:
            self.sign = -1.0

    def normals(self, u, v, fine):
        e = 1e-3 if fine else 6e-3
        wrap = (lambda x: x % 1.0) if self.closed else (lambda x: np.clip(x, 0, 1))
        clip = lambda x: np.clip(x, 0, 1)
        # Just inside the ends, where a tube closed to a point has no direction round it.
        v = np.clip(v, 0.004, 0.996)
        du = self.fn(wrap(u + e), v, fine) - self.fn(wrap(u - e), v, fine)
        dv = self.fn(u, clip(v + e), fine) - self.fn(u, clip(v - e), fine)
        n = np.cross(du, dv)
        return self.sign * n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-12)


GRIP = (bc.HAND_X + 0.03, 1.52)  # what a hand closes on runs along Y through this (x, z), as FIST in src/render/bodyRig.ts
# A hand's fingers: (y, radius, how far round the grip it reaches).
FOUR_FINGERS = [(-0.030, 0.0100, 1.0), (-0.0105, 0.0105, 1.05), (0.0095, 0.0100, 1.0), (0.028, 0.0088, 0.92)]
THREE_FINGERS = [(-0.026, 0.0135, 1.0), (0.0, 0.0142, 1.05), (0.026, 0.0125, 0.95)]


class Model:
    """
    One Body: add its pieces, then `finish()`. `ps1`: made as a PlayStation character (Metal Gear Solid's), a small unfiltered atlas of
    15-bit colour; its pieces are to be few, angular and broadly painted.
    """

    def __init__(self, name, ps1=False):
        self.name, self.pieces, self.ps1 = name, [], ps1
        self.atlas, self.pad = (256, 1) if ps1 else (ATLAS, PAD)

    def mitts(self, paint, size=(26, 40), weights=bc.rigid('hand_L')):
        """Both hands as a PlayStation game has them: one block of fingers curled round the grip, and a thumb."""
        path = [(0.755, 0, 1.522), (0.785, 0, 1.543), (0.815, 0, 1.549), (0.840, 0, 1.530), (0.836, 0, 1.502), (0.812, 0, 1.493)]
        self.add('mitt', tube(path, [(0.024, 0.020), (0.036, 0.016), (0.040, 0.013), (0.038, 0.012), (0.035, 0.011), (0.030, 0.006)], (0, 0, 1), sup=4), 6, 5, size, paint, weights, mirror=True)
        self.add('thumb', tube([(0.782, -0.028, 1.535), (0.798, -0.048, 1.512), (0.822, -0.042, 1.494)], [(0.012, 0.012), (0.012, 0.011), (0.004, 0.004)], (0, 1, 0.3)), 4, 2, (10, 14), paint, weights, mirror=True)

    def add(self, *a, **k):
        """See `Piece`."""
        self.pieces.append(Piece(*a, **k))

    def hands(self, paint, size=1.0, fingers=FOUR_FINGERS, segs=5, texels=1.0, weights=bc.rigid('hand_L')):
        """
        Both hands, closed round a grip through GRIP. `size` swells them (big paws, gauntlets) while they still close on the same grip.
        `paint(u, v, P, N)` is called for the palm, each finger (v 1 at the tip) and the thumb.
        """
        about = (lambda p: p) if size == 1.0 else (lambda p: (GRIP[0] + (p[0] - GRIP[0]) * size, p[1] * size, 1.53 + (p[2] - 1.53) * size))
        thick = lambda rs: [(a * size, b * size) for a, b in rs]
        px = lambda w, h: (w * texels, h * texels)
        self.add('palm', tube([about(p) for p in [(0.768, 0, 1.526), (0.786, 0.0, 1.536), (0.806, 0, 1.546), (0.818, -0.001, 1.546), (0.824, -0.001, 1.542)]],
                              thick([(0.024, 0.016), (0.034, 0.019), (0.041, 0.016), (0.036, 0.011), (0.002, 0.002)]), (0, 0, 1), sup=2.6), 8, [0, 0.25, 0.5, 0.75, 1],
                 px(56, 56), paint, weights, mirror=True)
        for i, (y, r, reach) in enumerate(fingers):
            y, r = y * size, r * size
            grow = 0.0105 * (size - 1) + max(0.0, r / size - 0.0105) * size
            arc = []
            for deg in (100, 58, 12, -38, -88, -128):
                a = math.radians(deg)
                arc.append((GRIP[0] + (0.0275 * reach + grow) * math.cos(a), y * (1.0 if deg > 0 else 0.94), GRIP[1] + (0.0265 * reach + grow) * math.sin(a)))
            self.add(f'finger{i}', tube(arc, [(r, r)] * 4 + [(r * 0.95, r * 0.9), (r * 0.1, r * 0.1)], (0, 1, 0)), 5, segs, px(24, 48), paint, weights, mirror=True)
        self.add('thumb', tube([about(p) for p in [(0.778, -0.026, 1.532), (0.782, -0.044, 1.518), (0.796, -0.050, 1.500), (0.818, -0.046, 1.490), (0.832, -0.040, 1.492)]],
                               thick([(0.012, 0.012), (0.0125, 0.012), (0.0115, 0.011), (0.011, 0.010), (0.001, 0.001)]), (0, 1, 0.3)), 6, 4, px(32, 40), paint, weights, mirror=True)

    def feet(self, paint, width=1.0, length=1.0, height=1.0, curl=0.0, size=(110, 100), name='foot'):
        """Both shod feet, heel at y 0.066, about 0.285 * `length` long; `curl` lifts the toe (m) into a point like a jester's."""
        f = profile([(0, 0.001, 0.036, 0.034), (0.06, 0.042, 0.080, 0), (0.3, 0.046, 0.098, 0), (0.55, 0.050, 0.074, 0), (0.8, 0.052, 0.060, 0), (0.95, 0.038, 0.050, 0.006), (1.0, 0.001, 0.028, 0.026)])

        def foot(u, v, fine):
            w, top, bottom = f(v)
            a = u * 2 * PI
            c, s = np.cos(a), np.sin(a)
            y = 0.066 - v * 0.285 * length
            q = np.sign(s) * np.abs(s) ** np.where(s < 0, 0.45, 0.9)
            crease = 0.003 * np.cos(y * 220) * gauss(y + 0.09, 0.03) * (s > 0) if fine else 0.0
            up = curl * sm(0.72, 1.0, v) ** 1.5 if curl else 0.0
            return xyz(0.1 + 0.010 * v * v + width * w * np.sign(c) * np.abs(c) ** 0.8, y, height * ((top + bottom) / 2 + (top - bottom) / 2 * q) + crease + up)

        self.add(name, foot, 10, [0, 0.06, 0.35, 0.6, 0.9, 1.0], size, paint, bc.foot_weights, mirror=True)

    def lock(self, name, path, radii, ref, colours, sides=6, segs=5, size=(44, 90), weights=falling(1.42, 1.64), mirror=True, seed=0.0, root=0.0, grey=0.0, **k):
        """A lock of hair along `path`, in `colours` (base, dark, light)."""
        self.add(name, tube(path, radii, ref, ridges=0.10, n_ridges=3, seed=seed), sides, segs, size, strands(*colours, seed, 14, root, grey), weights, mirror=mirror, ao=0.7, **k)

    # ------------------------------------------------------------ atlas, paint and bake

    def _pack(self):
        """Pack every piece's rectangle on a skyline, each as low as it will go; all scaled together by the most that fits."""
        order = sorted(self.pieces, key=lambda p: (-p.size[1], -p.size[0]))
        scale = 1.6
        while True:
            top = np.zeros(self.atlas, int)  # how high each column of texels is filled
            for p in order:
                w, h = (max(6, int(round(s * scale))) + 2 * self.pad for s in p.size)
                if w > self.atlas:
                    break
                y, x = min((int(top[x:x + w].max()), x) for x in range(0, self.atlas - w + 1, 2))
                if y + h > self.atlas:
                    break
                p.rect = (x, y, w, h)
                top[x:x + w] = y + h
            else:
                return scale
            scale *= 0.985

    def _occluders(self):
        verts, faces, n = [], [], 0
        for p in self.pieces:
            nu, nv = max(13, len(p.us) * 2), max(9, len(p.vs) * 2)
            u, v = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv))
            P = p.fn(u, v, False).reshape(-1, 3)
            for m in ((1, -1) if p.mirror else (1,)):
                verts.append(P * np.array([m, 1, 1]))
                faces.append(grid_faces(nu, nv) + n)
                n += len(P)
        return BVHTree.FromPolygons(np.concatenate(verts).tolist(), np.concatenate(faces).tolist())

    def _bake(self, ao):
        """The atlas as sRGB in 0..1, row 0 at the bottom (Blender's way up)."""
        img = np.zeros((self.atlas, self.atlas, 3))
        tree = self._occluders() if ao else None
        for p in self.pieces:
            x0, y0, w, h = p.rect
            iw, ih = w - 2 * self.pad, h - 2 * self.pad
            gu = np.clip(((np.arange(w * SUPER) + 0.5) / SUPER - self.pad) / iw, 0, 1)
            gv = np.clip(((np.arange(h * SUPER) + 0.5) / SUPER - self.pad) / ih, 0, 1)
            u, v = np.meshgrid(gu, gv)
            P, N = p.fn(u, v, True), p.normals(u, v, True)
            c = p.paint(u, v, P, N)
            c = c.c if isinstance(c, Paint) else c
            # The relief the triangles cannot show, lit from above in front: how the fine surface faces that light beside the coarse one.
            relief = (N - p.normals(u, v, False)) @ KEY
            light = 1 + 0.62 * p.bump * np.clip(relief, -0.8, 0.5)
            if ao:
                step = 5
                su, sv = np.meshgrid(np.linspace(0, 1, max(4, w // step)), np.linspace(0, 1, max(4, h // step)))
                a = ambient(tree, p.fn(su, sv, False).reshape(-1, 3), p.normals(su, sv, False).reshape(-1, 3)).reshape(su.shape)
                a = zoom(gaussian_filter(a, 0.9, mode='nearest'), (h * SUPER / a.shape[0], w * SUPER / a.shape[1]), order=1, mode='nearest', grid_mode=True)[:h * SUPER, :w * SUPER]
                light = light * (1 - p.ao * (1 - np.clip(0.42 + 0.78 * a, 0.42, 1.06)))
            c = np.clip(c * light[..., None], 0, 1)
            img[y0:y0 + h, x0:x0 + w] = c.reshape(h, SUPER, w, SUPER, 3).mean((1, 3))
        return img

    # ------------------------------------------------------------ the mesh

    def _build(self, B, p, mirror):
        """The piece as an object of Body `B`: seams and points welded, UVs into the atlas, normals from the true surface."""
        nu, nv = len(p.us), len(p.vs)
        u, v = np.meshgrid(p.us, p.vs)
        P = p.fn(u, v, False).reshape(-1, 3)
        N = p.normals(u, v, False).reshape(-1, 3)
        assert np.isfinite(P).all() and np.isfinite(N).all(), f'{p.name}: a point is not a number'
        x0, y0, w, h = p.rect
        UV = np.stack([(x0 + self.pad + u * (w - 2 * self.pad)) / self.atlas, (y0 + self.pad + v * (h - 2 * self.pad)) / self.atlas], -1).reshape(-1, 2)
        keys, index, first = {}, [], []
        for i, q in enumerate(P):
            k = tuple(np.round(q, 5))
            if k not in keys:
                keys[k] = len(first)
                first.append(i)
            index.append(keys[k])
        quads = grid_faces(nu, nv)
        if (p.sign < 0) != mirror:
            quads = quads[:, ::-1]
        faces, corners = [], []
        for q in quads:
            vs, cs = [], []
            for c in q:
                if index[c] not in vs:
                    vs.append(index[c])
                    cs.append(c)
            if len(vs) >= 3 and len({tuple(np.round(P[c], 5)) for c in cs}) >= 3:
                faces.append(vs)
                corners += cs
        V, VN = P[first], N[first]
        weights = [p.weights(Vector(q)) for q in V]
        if mirror:
            V, VN = V * [-1, 1, 1], VN * [-1, 1, 1]
            swap = {'_L': '_R', '_R': '_L'}
            weights = [{(n[:-2] + swap[n[-2:]] if n[-2:] in swap else n): x for n, x in ws.items()} for ws in weights]
        name = p.name + ('_R' if mirror else '')
        me = bpy.data.meshes.new(name)
        me.from_pydata(V.tolist(), [], faces)
        for m in B.mats:
            me.materials.append(m)
        me.uv_layers.new(name='UVMap').data.foreach_set('uv', UV[corners].astype(np.float32).ravel())
        me.polygons.foreach_set('material_index', [B.mat_index['Skirt' if p.team else 'Body']] * len(faces))
        me.polygons.foreach_set('use_smooth', [True] * len(faces))
        me.normals_split_custom_set_from_vertices(VN.tolist())
        obj = bpy.data.objects.new(f'{B.name}.{name}', me)
        B.collection.objects.link(obj)
        for i, ws in enumerate(weights):
            top = sorted(ws.items(), key=lambda kv: -kv[1])[:4]
            total = sum(x for _, x in top)
            for n, x in top:
                assert n in bc.BONES, f'{p.name}: no bone "{n}"'
                if x / total >= 0.01:
                    (obj.vertex_groups.get(n) or obj.vertex_groups.new(name=n)).add([i], x / total, 'REPLACE')
        B.parts.append(obj)
        return sum(len(f) - 2 for f in faces)

    def finish(self):
        """Pack, bake, build and (with `--save` or `--out DIR`) export the model. Returns, and prints, a report."""
        ao, save = '--no-ao' not in sys.argv, '--save' in sys.argv
        out = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else None
        assert any(p.team for p in self.pieces), 'a Body needs a Team-coloured piece (team=True)'
        title = self.name.capitalize()
        B = bc.Body(title, {'Body': (0xffffff, 0.0, 0.85, True), 'Skirt': (0xffffff, 0.0, 0.85, True)})
        scale = self._pack()
        counts = {}
        for p in self.pieces:
            counts[p.name] = self._build(B, p, False) + (self._build(B, p, True) if p.mirror else 0)
        img = self._bake(ao)
        if self.ps1:  # 15-bit colour, dithered as the console did it
            bayer = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16 - 0.47
            img = np.clip(np.round(img * 31 + 0.3 * np.tile(bayer, (self.atlas // 4,) * 2)[..., None]), 0, 31) / 31
        im = bpy.data.images.get(f'{title}_Tex')
        if im:
            bpy.data.images.remove(im)
        im = bpy.data.images.new(f'{title}_Tex', self.atlas, self.atlas, alpha=False)
        im.pixels.foreach_set(np.concatenate([img, np.ones((self.atlas, self.atlas, 1))], 2).astype(np.float32).ravel())
        im.file_format = 'PNG'
        im.pack()
        for m in B.mats:
            nodes = m.node_tree.nodes
            tex = nodes.get('Tex') or nodes.new('ShaderNodeTexImage')
            tex.name, tex.image = 'Tex', im
            if self.ps1:
                tex.interpolation = 'Closest'
            m.node_tree.links.new(tex.outputs['Color'], nodes['Principled BSDF'].inputs['Base Color'])
            nodes.active = tex
        if out:
            blend, glb = None, os.path.join(out, f'{self.name}.glb')
        else:
            blend, glb = os.path.join(HERE, f'{self.name}.blend'), os.path.join(bc.REPO, 'public', 'models', f'{self.name}.glb')
        report = {**B.finish(save or bool(out), blend, glb), 'atlas_scale': round(scale, 3), 'parts': counts}
        print(report)
        return report


def grid_faces(nu, nv):
    i = np.arange(nv - 1)[:, None] * nu + np.arange(nu - 1)[None]
    return np.stack([i, i + 1, i + nu + 1, i + nu], -1).reshape(-1, 4)


def hemisphere(n):
    i = np.arange(n) + 0.5
    r, a = np.sqrt(i / n), PI * (1 + 5 ** 0.5) * i
    return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - i / n)], -1)


def ambient(tree, P, N, rays=40, reach=0.30):
    """How open each point is to the light round it (0..1), nearer blockers counting for more; light from above for more than from below."""
    dirs = hemisphere(rays)
    out = np.ones(len(P))
    for k, (p, n) in enumerate(zip(P, N)):
        a = np.array([1.0, 0, 0]) if abs(n[0]) < 0.8 else np.array([0, 1.0, 0])
        t = np.cross(n, a)
        t /= max(np.linalg.norm(t), 1e-9)
        D = dirs @ np.stack([t, np.cross(n, t), n])
        o = Vector(p + n * 0.004)
        got = total = 0.0
        for d in D:
            w = 1 + 0.5 * d[2]
            total += w
            dist = tree.ray_cast(o, Vector(d), reach)[3]
            got += w * (1.0 if dist is None else (dist / reach) ** 1.2)
        out[k] = got / total
    return out


KEY = np.array([0.25, -0.55, 0.80])
KEY = KEY / np.linalg.norm(KEY)
