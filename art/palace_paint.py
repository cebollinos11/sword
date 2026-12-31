"""The Palace's painted textures (`art/build_battle_palace.py`), drawn in numpy: tilework, carved plaster, rugs, lattice windows. Each is a
small tile that repeats (the game draws 240 lines, so a pattern has to read big), returned as an array of sRGB bytes, the first row the top."""
import numpy as np

SS = 4  # drawn this many times finer, then averaged

CREAM, WHITE, GOLD, DEEP_GOLD = 0xead7b2, 0xf6efdd, 0xe9b949, 0xa8701f
TEAL, TURQ, LAPIS, NIGHT = 0x1b8f8c, 0x46c3b6, 0x2a52b8, 0x1b2a6b
TERRA, RUST, WINE, ROSE = 0xc0683f, 0x8f3b2a, 0x7d1d33, 0xc9465a
SAND, LEAF, EMERALD, WOOD = 0xdcb780, 0x3f7a3a, 0x15694f, 0x6a4126


def rgb(h):
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], float)


class Tile:
    def __init__(self, w, h, ground):
        self.w, self.h = w, h
        self.img = np.ones((h * SS, w * SS, 3)) * rgb(ground)
        v, u = np.mgrid[0:h * SS, 0:w * SS]
        # u to the right, v up, each 0 to 1 at the pixels' centres.
        self.u, self.v = (u + 0.5) / (w * SS), 1 - (v + 0.5) / (h * SS)
        self.rng = np.random.default_rng(w * 7 + h * 13 + ground)

    def fill(self, mask, colour, amount=1.0):
        a = (np.asarray(mask, float) * amount)[..., None]
        self.img = self.img * (1 - a) + rgb(colour) * a
        return self

    def grain(self, amount, cells=16):
        """Uneven colour: blotches that repeat with the tile, and a little noise."""
        g = self.rng.normal(0, 1, (cells, cells))
        y, x = (self.v * cells) % cells, (self.u * cells) % cells
        i, j = np.floor(y).astype(int), np.floor(x).astype(int)
        fy, fx = y - i, x - j
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        s = lambda a, b: g[a % cells, b % cells]
        n = (s(i, j) * (1 - fx) + s(i, j + 1) * fx) * (1 - fy) + (s(i + 1, j) * (1 - fx) + s(i + 1, j + 1) * fx) * fy
        self.img = self.img * (1 + amount * n[..., None])
        return self

    def done(self):
        px = np.clip(self.img, 0, 255).reshape(self.h, SS, self.w, SS, 3).mean((1, 3))
        return px.round().astype(np.uint8)


def star(x, y, r):
    """An eight-pointed star (two squares, one turned) about the origin: true inside."""
    return np.minimum(np.maximum(abs(x), abs(y)), (abs(x) + abs(y)) / np.sqrt(2)) < r


def wrap(t):
    return (t + 0.5) % 1.0 - 0.5


def zellige(ground, star_c, small_c, line=WHITE, w=64):
    """Stars on the tile's middle and corners, crosses between them."""
    t = Tile(w, w, ground)
    x, y = t.u - 0.5, t.v - 0.5
    cx, cy = wrap(t.u), wrap(t.v)
    t.fill(star(x, y, 0.33), line).fill(star(x, y, 0.285), star_c).fill(star(x, y, 0.14), line).fill(star(x, y, 0.10), small_c)
    t.fill(star(cx, cy, 0.20), line).fill(star(cx, cy, 0.16), small_c).fill(star(cx, cy, 0.07), line)
    return t.grain(0.07).done()


def court():
    """Pale marble flags with a small inlaid star where four meet."""
    t = Tile(64, 64, WHITE)
    t.fill(((np.floor(t.u * 2) + np.floor(t.v * 2)) % 2) == 0, CREAM, 0.75)
    x, y = wrap(t.u * 2) / 2, wrap(t.v * 2) / 2
    t.fill((abs(x) < 0.012) | (abs(y) < 0.012), 0x9a8a70, 0.7)
    cx, cy = wrap(t.u), wrap(t.v)
    t.fill(star(cx, cy, 0.13), GOLD).fill(star(cx, cy, 0.105), TEAL)
    x, y = t.u - 0.5, t.v - 0.5
    t.fill(star(x, y, 0.13), GOLD).fill(star(x, y, 0.105), LAPIS)
    return t.grain(0.06).done()


def pavers():
    """Warm fired-clay squares set corner to corner, a glazed blue key tile at each crossing."""
    t = Tile(64, 64, TERRA)
    a, b = (t.u + t.v) * 2, (t.u - t.v) * 2
    t.fill((np.floor(a) + np.floor(b)) % 2 == 0, 0xd68b58, 0.8)
    t.fill((abs(wrap(a)) < 0.05) | (abs(wrap(b)) < 0.05), 0xe2c08c, 0.8)
    d = np.maximum(abs(wrap(a)), abs(wrap(b)))
    t.fill(d < 0.17, TURQ)
    return t.grain(0.10).done()


def flags():
    """Sandstone paving in broken courses."""
    t = Tile(64, 64, SAND)
    row = np.floor(t.v * 4)
    u = t.u * 2 + 0.5 * (row % 2)
    k = (np.floor(u) % 2 + 2 * row)
    t.img *= (0.90 + 0.05 * (k * 3 % 5))[..., None]
    t.fill((abs(wrap(t.v * 4)) < 0.05) | (abs(wrap(u)) < 0.025), 0x8d6c46, 0.65)
    return t.grain(0.08).done()


def sand():
    t = Tile(64, 64, 0xd9b27a)
    w = np.sin(2 * np.pi * (t.v * 6 + 0.12 * np.sin(2 * np.pi * t.u * 2)))
    t.img *= (1 + 0.05 * w)[..., None]
    return t.grain(0.06, 8).done()


def grass():
    t = Tile(64, 64, 0x4d8a3f)
    t.grain(0.16, 32).grain(0.12, 8)
    for _ in range(60):
        x, y = t.rng.random(2)
        c = [ROSE, WHITE, GOLD][t.rng.integers(3)] if t.rng.random() < 0.3 else 0x86b554
        t.fill((abs(wrap(t.u - x)) < 0.012) & (abs(wrap(t.v - y)) < 0.02), c, 0.8)
    return t.done()


def leaves(ground=0x2f6a35, light=0x5f9c48, bloom=None):
    t = Tile(64, 64, ground)
    for k in range(170):
        x, y = t.rng.random(2)
        dx, dy = wrap(t.u - x), wrap(t.v - y)
        r = 0.045 + 0.03 * t.rng.random()
        inside = dx * dx + (dy * 1.4) ** 2 < r * r
        t.fill(inside, light if k % 3 else 0x3d7f3c, 0.75)
        t.fill(inside & (dy < -0.4 * r), 0x17381f, 0.55)
    if bloom:
        for _ in range(14):
            x, y = t.rng.random(2)
            d = np.hypot(wrap(t.u - x), wrap(t.v - y))
            t.fill(d < 0.045, bloom).fill(d < 0.016, GOLD)
    return t.done()


def wall():
    """A storey of wall, 2.5 m wide and 5 m high: a dado of tilework, a gold band, plaster, and a painted frieze at the top."""
    t = Tile(64, 128, CREAM)
    v = t.v * 5  # metres up
    # The plaster: a faint carved trellis.
    a, b = wrap((t.u + v / 2.5) * 2), wrap((t.u - v / 2.5) * 2)
    field = (v > 1.75) & (v < 4.25)
    t.fill(field & ((abs(a) < 0.07) | (abs(b) < 0.07)), 0xcdb083, 0.8)
    t.fill(field & (np.maximum(abs(wrap(a + 0.5)), abs(wrap(b + 0.5))) < 0.16), 0xf8ecd0, 0.8)
    # The dado.
    dado = v < 1.4
    x, y = wrap(t.u * 2), wrap(v / 1.25)
    t.fill(dado, TEAL).fill(dado & star(x, y, 0.36), WHITE).fill(dado & star(x, y, 0.30), LAPIS).fill(dado & star(x, y, 0.13), GOLD)
    t.fill(dado & star(wrap(x + 0.5), wrap(y + 0.5), 0.17), WHITE).fill(dado & star(wrap(x + 0.5), wrap(y + 0.5), 0.12), TERRA)
    t.fill(v < 0.16, NIGHT)
    t.fill((v > 1.4) & (v < 1.56), GOLD).fill((v > 1.56) & (v < 1.7), LAPIS)
    # The frieze: lapis with a running gold vine.
    fr = (v > 4.3) & (v < 4.85)
    t.fill(fr, LAPIS)
    wave = 4.575 + 0.13 * np.sin(2 * np.pi * t.u * 2)
    t.fill(fr & (abs(v - wave) < 0.055), GOLD)
    t.fill(fr & (np.hypot(wrap(t.u * 4 + 0.25) / 4 * 2.5, v - 4.575) < 0.10), WHITE)
    t.fill(((v > 4.2) & (v < 4.3)) | (v > 4.85), GOLD)
    return t.grain(0.05).done()


def plaster():
    """The outer walls: big sandstone courses, a tiled string course each storey."""
    t = Tile(64, 128, 0xe3c391)
    v = t.v * 5
    row = np.floor(v / 0.625)
    u = t.u * 2 + 0.5 * (row % 2)
    t.img *= (0.93 + 0.035 * ((np.floor(u) * 5 + row * 3) % 5))[..., None]
    t.fill((abs(wrap(v / 0.625)) < 0.05) | (abs(wrap(u)) < 0.018), 0xa9824f, 0.6)
    band = v > 4.4
    t.fill(band, TEAL)
    x, y = wrap(t.u * 4), (v - 4.68) / 0.625
    t.fill(band & star(x, y, 0.34), WHITE).fill(band & star(x, y, 0.27), LAPIS)
    t.fill((v > 4.36) & (v < 4.44) | (v > 4.92), GOLD)
    return t.grain(0.06).done()


def carved():
    """Pierced stone, for parapets: a row of keyhole openings under a rail."""
    t = Tile(64, 64, 0xf0dcb4)
    x = wrap(t.u * 4) / 4 * 1.6
    y = t.v
    hole = (np.hypot(x, y - 0.55) < 0.125) | ((abs(x) < 0.075) & (y > 0.18) & (y < 0.55))
    t.fill(hole, 0x54412f)
    t.fill((np.hypot(x, y - 0.55) < 0.165) & ~hole & (y > 0.5), GOLD, 0.8)
    t.fill((y > 0.86) | (y < 0.09), 0xfff2d4).fill((y > 0.80) & (y < 0.86), 0xa8834f)
    return t.grain(0.04).done()


def coffers():
    """A ceiling of painted cedar: gold stars sunk in blue."""
    t = Tile(64, 64, WOOD)
    x, y = wrap(t.u * 2), wrap(t.v * 2)
    m = np.maximum(abs(x), abs(y))
    t.fill(m < 0.41, DEEP_GOLD).fill(m < 0.37, NIGHT).fill(star(x, y, 0.24), GOLD).fill(star(x, y, 0.17), WINE).fill(star(x, y, 0.07), GOLD)
    return t.grain(0.06).done()


def voussoir():
    """An arch's stones, red and white in turn (four to the tile)."""
    t = Tile(64, 16, WHITE)
    t.fill(np.floor(t.u * 4) % 2 == 0, 0xb9483a)
    t.fill(abs(wrap(t.u * 4 + 0.0)) < 0.05, 0x6d4630, 0.7)
    t.fill((t.v > 0.86) | (t.v < 0.12), GOLD)
    return t.grain(0.05).done()


def dome(ground, line, mark):
    """A gore of a dome (u round, v up): a net of lozenges that closes on the crown, a band of script at the foot."""
    t = Tile(64, 128, ground)
    a, b = wrap(t.u * 2 + t.v * 4), wrap(t.u * 2 - t.v * 4)
    t.fill((abs(a) < 0.07) | (abs(b) < 0.07), line)
    t.fill(np.maximum(abs(wrap(a + 0.5)), abs(wrap(b + 0.5))) < 0.17, mark)
    foot = t.v < 0.15
    t.fill(foot, NIGHT).fill(foot & (abs(t.v - 0.075 - 0.03 * np.sin(2 * np.pi * t.u * 4)) < 0.014), WHITE)
    t.fill((abs(t.v - 0.15) < 0.012) | (t.v < 0.012), GOLD)
    return t.grain(0.06).done()


def lattice():
    """A window by night: warm light through a turned-wood screen."""
    t = Tile(64, 64, 0xffc767)
    d = np.hypot(t.u - 0.5, t.v - 0.45)
    t.img *= (1.08 - 0.7 * d)[..., None]
    x, y = wrap(t.u * 4), wrap(t.v * 4)
    bars = (abs(x) < 0.09) | (abs(y) < 0.09) | (abs(abs(x) + abs(y) - 0.5) < 0.09)
    return t.fill(bars, 0x4a2412, 0.92).done()


def rug(field, border, accent, light=CREAM, w=64, h=96):
    """A whole rug (the tile is the rug, its long side up): borders, a medallion, corner pieces."""
    t = Tile(w, h, field)
    asp = h / w
    x, y = (t.u - 0.5), (t.v - 0.5) * asp
    edge = np.minimum(0.5 - abs(x), 0.5 * asp - abs(y))
    along = np.where(0.5 - abs(x) < 0.5 * asp - abs(y), y, x)
    for lo, hi, c in ((-1, 0.03, light), (0.03, 0.05, accent), (0.05, 0.145, border), (0.145, 0.165, light)):
        t.fill((edge >= lo) & (edge < hi), c)
    b = (edge > 0.05) & (edge < 0.145)
    k = wrap(along * 8)
    t.fill(b & (abs(k) / 8 + abs(edge - 0.0975) < 0.036), accent).fill(b & (abs(k) / 8 + abs(edge - 0.0975) < 0.016), light)
    m = abs(x) * 1.55 + abs(y)
    lobes = 0.03 * np.cos(8 * np.arctan2(y, x))
    inside = edge > 0.165
    t.fill(inside & (m < 0.50 + lobes), accent).fill(inside & (m < 0.46 + lobes), border).fill(inside & (m < 0.30 + lobes), light)
    t.fill(inside & (m < 0.26 + lobes), field).fill(star(x, y, 0.09), accent).fill(star(x, y, 0.05), light)
    corner = (0.5 - abs(x)) + (0.5 * asp - abs(y))
    t.fill(inside & (corner < 0.50), border).fill(inside & (abs(corner - 0.50) < 0.018), light)
    q = np.hypot(wrap(t.u * 6) / 6, wrap(t.v * 6 * asp) / 6)
    t.fill(inside & (m > 0.55) & (corner > 0.55) & (q < 0.022), accent)
    return t.grain(0.07, 12).done()


def medallion(field, ring, gold=GOLD, n=16, w=128):
    """The inlay a floor Objective is fought on (one tile, 12 m across): rings round a star of many points."""
    t = Tile(w, w, field)
    x, y = (t.u - 0.5) * 2, (t.v - 0.5) * 2
    r, a = np.hypot(x, y), np.arctan2(y, x)
    zig = abs(wrap(a * n / (2 * np.pi))) * 2
    t.fill(r < 0.98, gold).fill(r < 0.94, ring).fill((r < 0.94) & (r > 0.76) & (zig < 0.5 * (0.94 - r) / 0.18 + 0.12), WHITE)
    t.fill(r < 0.76, gold).fill(r < 0.72, field)
    t.fill(r < 0.36 + 0.34 * (1 - zig), gold).fill(r < 0.32 + 0.34 * (1 - zig), ring)
    t.fill(r < 0.34, gold).fill(r < 0.30, WHITE).fill(star(x, y, 0.21), ring).fill(star(x, y, 0.11), gold)
    return t.grain(0.05, 24).done()


def water():
    """Moonlit ripples (drawn half through, and drifting, in the game)."""
    t = Tile(64, 64, 0x2b7fa8)
    p = 2 * np.pi
    n = np.sin(p * (t.u * 2 + 0.25 * np.sin(p * t.v * 2))) + np.sin(p * (t.v * 3 + 0.2 * np.sin(p * t.u * 2 + 1))) + np.sin(p * (t.u + t.v) * 2 + 2 * np.sin(p * t.v))
    t.fill(n > 1.2, 0x74c9dc, 0.7).fill(n > 2.0, 0xf2fbff, 0.95).fill(n < -1.5, 0x15557f, 0.6)
    return t.done()


def coins():
    """Heaped gold."""
    t = Tile(64, 64, 0xb27a1e)
    for k in range(150):
        x, y = t.rng.random(2)
        dx, dy = wrap(t.u - x), wrap(t.v - y) * (1.0 + t.rng.random())
        d = np.hypot(dx, dy)
        t.fill(d < 0.058, 0x7a4b10).fill(d < 0.050, GOLD).fill((d < 0.050) & (dx + dy > 0.02), 0xfff0a6).fill(d < 0.022, 0xcf9428)
        if k % 25 == 0:
            t.fill(star(dx, dy, 0.032), [0xd01f45, 0x1fae6b, 0x2b6fe0][k // 25 % 3])
    return t.done()


def bark():
    t = Tile(32, 32, 0x8a6238)
    t.fill(abs(wrap(t.v * 4 + 0.25 * abs(wrap(t.u * 4)) * 2)) < 0.14, 0x4b3019)
    return t.grain(0.12, 8).done()


def silk(a, b):
    """Striped cloth."""
    t = Tile(32, 32, a)
    return t.fill(np.floor(t.u * 4) % 2 == 0, b).fill(abs(wrap(t.u * 4)) < 0.06, GOLD).grain(0.05, 8).done()


TEXTURES = {
    'Court': court, 'Arcade': lambda: zellige(0x2f9c95, WHITE, LAPIS, 0xf0e2c0), 'Terrace': pavers, 'Flags': flags, 'Sand': sand, 'Lawn': grass,
    'Hedge': leaves, 'Roses': lambda: leaves(bloom=ROSE), 'Inner': wall, 'Outer': plaster, 'Carved': carved, 'Coffers': coffers, 'Arch': voussoir,
    'DomeBlue': lambda: dome(LAPIS, TURQ, GOLD), 'DomeGold': lambda: dome(0xd89a2e, 0xfbe08a, 0xb5342f), 'DomeTeal': lambda: dome(TEAL, 0xa6ead9, GOLD),
    'Lattice': lattice, 'RugRed': lambda: rug(0xa3222f, NIGHT, GOLD), 'RugBlue': lambda: rug(0x24489c, WINE, GOLD), 'RugGreen': lambda: rug(EMERALD, 0x9c3b22, GOLD),
    'RugViolet': lambda: rug(0x5b2a86, 0x15635f, 0xf0b64e), 'VaultFloor': lambda: zellige(0x23150f, GOLD, 0x9c2f27, DEEP_GOLD), 'ThroneFloor': lambda: zellige(NIGHT, WHITE, GOLD, LAPIS),
    'PoolTiles': lambda: zellige(TURQ, LAPIS, WHITE, 0xbff0e4), 'StarCourt': lambda: medallion(LAPIS, TEAL), 'StarVault': lambda: medallion(WINE, 0x24150f),
    'StarThrone': lambda: medallion(TEAL, NIGHT, n=12), 'Water': water, 'Coins': coins, 'Bark': bark, 'SilkRed': lambda: silk(0xb3263a, 0xf2dfb8), 'SilkBlue': lambda: silk(0x2b56b5, 0xf2dfb8),
}


def sheet(path):
    """All of them side by side, to look at."""
    from PIL import Image
    tiles = [(k, f()) for k, f in TEXTURES.items()]
    out = Image.new('RGB', (8 * 200, 200 * ((len(tiles) + 7) // 8)))
    for n, (_, px) in enumerate(tiles):
        im = Image.fromarray(np.tile(px, (1 if max(px.shape[:2]) > 64 else 2,) * 2 + (1,)))
        im.thumbnail((190, 190), Image.NEAREST)
        out.paste(im.resize((int(im.width * 190 / max(im.size)), int(im.height * 190 / max(im.size))), Image.NEAREST), (n % 8 * 200, n // 8 * 200))
    out.save(path)


if __name__ == '__main__':
    import sys
    sheet(sys.argv[1])
