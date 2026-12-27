"""
The palace rooms' own textures (public/textures/battle, 64 px, original work, CC0): star tiles, carved stucco and a carpet.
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


zellige(), stucco(), carpet()
