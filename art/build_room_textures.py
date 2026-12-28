"""
The themed rooms' own textures (public/textures/battle, 64 px, original work, CC0). The palace's: star tiles, carved stucco and a carpet.
The frozen keep's: black slab, frosted flagstones, rough ice and a band of silver seals.
Run: <python with numpy and pillow> art/build_room_textures.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / 'public/textures/battle'
N = 64
rng = np.random.default_rng(5)
yy, xx = np.mgrid[0:N, 0:N]


def star(cx, cy, r):
    """An eight-pointed star, two squares crossed, wrapped round the tile."""
    dx = np.abs((xx - cx + N / 2) % N - N / 2)
    dy = np.abs((yy - cy + N / 2) % N - N / 2)
    return np.minimum(np.maximum(dx, dy), (dx + dy) / np.sqrt(2)) - r


def save(name, img, grain):
    img = img + rng.normal(0, grain, (N, N, 1))
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).convert('RGBA').save(OUT / f'{name}.png', optimize=True)


def zellige():
    img = np.zeros((N, N, 3)) + (38, 74, 120)
    cross = np.minimum(star(0, 0, 0), star(32, 32, 0))
    img[cross > 15] = (24, 116, 112)
    for c, ring, core in (((0, 0), (236, 226, 200), (196, 140, 48)), ((32, 32), (236, 226, 200), (150, 52, 36))):
        s = star(*c, 0)
        img[s < 13] = ring
        img[s < 10.5] = (30, 62, 108)
        img[s < 7.5] = (236, 226, 200)
        img[s < 5] = core
    # Grout between the hand-cut pieces.
    img[(xx % 16 == 0) & (cross > 13)] *= 0.72
    img[(yy % 16 == 0) & (cross > 13)] *= 0.72
    save('zellige_stars', img, 7)


def stucco():
    h = np.zeros((N, N))
    for cx, cy in ((0, 0), (32, 32)):
        s = star(cx, cy, 0)
        h += np.exp(-((s - 13) / 1.6) ** 2) + 0.8 * np.exp(-((s - 6) / 1.5) ** 2)
        a = np.arctan2((yy - cy + 32) % N - 32, (xx - cx + 32) % N - 32)
        h += 0.35 * (np.cos(8 * a) > 0.3) * (s > 7) * (s < 12)
    h += 0.7 * (np.abs(((xx + yy) % 32) - 16) < 1.2) * (star(0, 0, 0) > 14) * (star(32, 32, 0) > 14)
    h = np.clip(h, 0, 1.2)
    # Lit from the top left, as carving is read.
    light = np.roll(h, 1, 0) - np.roll(h, -1, 0) + np.roll(h, 1, 1) - np.roll(h, -1, 1)
    v = 158 + 46 * h - 34 * light
    save('arabesque_stucco', np.stack([v, v * 0.95, v * 0.86], -1), 6)


def carpet():
    img = np.zeros((N, N, 3)) + (150, 40, 34)
    d = np.abs((xx % 32) - 16) + np.abs((yy % 32) - 16)
    img[d < 14] = (34, 40, 92)
    img[d < 11] = (206, 160, 74)
    img[d < 9] = (150, 40, 34)
    img[d < 4] = (232, 214, 176)
    img[(d > 19) & ((xx + yy) % 4 < 2)] = (206, 160, 74)
    img[(d > 26)] = (232, 214, 176)
    img *= np.where(yy % 2 == 0, 1.0, 0.86)[..., None]
    save('palace_carpet', img, 9)



def noise(seed, *octaves):
    """Smooth noise that wraps round the tile, 0 to 1: `octaves` are (cells across, cells up, weight)."""
    r = np.random.default_rng(seed)
    out = np.zeros((N, N))
    for cx, cy, w in octaves:
        g = r.random((cy, cx))
        x, y = xx * cx / N, yy * cy / N
        i, j = x.astype(int), y.astype(int)
        u, v = x - i, y - j
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        a = g[j % cy, i % cx] * (1 - u) + g[j % cy, (i + 1) % cx] * u
        b = g[(j + 1) % cy, i % cx] * (1 - u) + g[(j + 1) % cy, (i + 1) % cx] * u
        out += w * (a * (1 - v) + b * v)
    return (out - out.min()) / (out.max() - out.min())


def ward_slab():
    """Great black slabs with worn edges, a pale scratch or two and rime in the joints."""
    worn = noise(11, (4, 4, 1), (9, 9, 0.7), (20, 20, 0.5))
    v = 138 + 52 * worn
    # Two courses of one slab, their upright joints half a tile apart.
    up = np.where(yy < 32, xx, (xx + 32) % N)
    joint = np.minimum(np.minimum(yy % 32, 31 - yy % 32), np.minimum(up, 63 - up))
    v = np.where(joint == 0, 74, v)
    v = np.where((joint == 1) & (yy % 32 < 16), v + 34, v)
    img = np.stack([v * 0.96, v, v * 1.05], -1)
    rime = noise(12, (16, 16, 1), (31, 31, 1))
    img[(joint <= 1) & (rime > 0.6)] = (196, 212, 226)
    save('ward_slab', img, 5)


def ward_flags():
    """Dark flagstones, uneven, frost lying in the joints and across the hollows."""
    v = np.zeros((N, N))
    joint = np.full((N, N), 99)
    shade = np.random.default_rng(13)
    for x0, y0, w, h in ((0, 0, 32, 20), (32, 0, 32, 32), (0, 20, 20, 24), (20, 20, 12, 24), (32, 32, 20, 32), (52, 32, 12, 32), (0, 44, 32, 20)):
        inn = (xx >= x0) & (xx < x0 + w) & (yy >= y0) & (yy < y0 + h)
        v[inn] = 118 + 40 * shade.random()
        joint[inn] = np.minimum(np.minimum(xx - x0, x0 + w - 1 - xx), np.minimum(yy - y0, y0 + h - 1 - yy))[inn]
    v += 34 * (noise(14, (6, 6, 1), (15, 15, 0.8)) - 0.5)
    v = np.where(joint == 0, 66, v)
    img = np.stack([v * 0.95, v, v * 1.06], -1)
    frost = np.clip((noise(15, (3, 3, 1), (8, 8, 0.6), (22, 22, 0.5)) - 0.56) * 4 + (joint < 2) * 0.35, 0, 0.8)[..., None]
    save('ward_flags', img * (1 - frost) + np.array([206, 220, 232]) * frost, 5)


def ward_ice():
    """Rough pale ice, opaque: clouded runs, deep blue where it is thick, white cracks."""
    n = noise(16, (3, 2, 1), (7, 4, 0.7), (18, 9, 0.4))[..., None]
    img = np.array([116, 160, 196]) * (1 - n) + np.array([226, 238, 246]) * n
    c = noise(17, (4, 4, 1), (9, 9, 0.5))
    img[np.abs(c - 0.5) < 0.012] = (246, 250, 252)
    img[np.abs(noise(18, (3, 5, 1), (8, 8, 0.4)) - 0.42) < 0.01] = (92, 132, 170)
    save('ward_ice', img, 5)


def ward_seal():
    """A band of silver let into black stone: rings, bars and notches, no letter of any script."""
    img = np.zeros((N, N, 3)) + (44, 47, 54)
    d = np.hypot((xx % 32) - 15.5, yy - 31.5)
    a = np.arctan2(yy - 31.5, (xx % 32) - 15.5)
    on = (np.abs(d - 12) < 1.4) | (np.abs(d - 5) < 1.1) | ((d > 5) & (d < 12) & (np.abs(np.sin(1.5 * a + (xx // 32))) < 0.16))
    on |= (np.abs(yy - 12) < 1.5) | (np.abs(yy - 51) < 1.5) | ((np.abs(yy - 31.5) < 17) & (xx % 32 < 1))
    img[on] = (188, 198, 208)
    img[np.roll(on, 1, 0) & ~on] = (20, 22, 26)
    save('ward_seal', img, 6)


zellige(), stucco(), carpet()
ward_slab(), ward_flags(), ward_ice(), ward_seal()
