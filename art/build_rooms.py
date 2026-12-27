"""
The themed Delver rooms' models (docs/plans/room-art.md): nine of a medieval castle, two each of an Arabian palace, a magical cave and the pits of hell.
Reads each room's Brushes from data/delver/rooms/<name>.json and writes public/models/rooms/<name>.glb, the lights of all (data/delver/roomArt.json) and,
with --save, art/rooms.blend (a collection a room).

Run: <python with bpy> art/build_rooms.py [<room>...] [--save]      (.claude/skills/make_model_opus56/scripts/setup.sh makes the python)

What a room's model must keep, which src/render/roomArt.test.ts checks: under 3.2 m over the floor below it, nothing stands more than 0.45 m out from a wall,
a Platform's side or a Block (a Fighter would walk through it), but what lies flat on the floor. `Room.tuck` draws back what does.
"""
import json
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

from room_kit import ROOT, TAU, Room, lerp, lumps, smooth, steps  # noqa: E402

WARM, COLD, AMBER, CYAN, VIOLET, SPORE, PINK, EMBER, BLOOD = '#ffa050', '#7aa8ff', '#ffc070', '#58d0ff', '#b478ff', '#6cffb4', '#ff78c8', '#ff6a28', '#ff3a1c'
SIDES = 'nesw'
# How far from a wall's middle its doorway's part reaches (the doorway may stand 1 m either way): a room's base begins there.
BAY = 3.3


def each_wall(r):
    """Each wall, and the runs of it (u0, u1) its base may dress: all of it, or either side of the doorway it may hold."""
    for s in SIDES:
        h = r.half_of(s)
        yield s, r.wall(s), ([(-h, -BAY), (BAY, h)] if s in r.doors else [(-h, h)])


def parts(r, door, shut):
    """Each wall that may hold a doorway: `door` lays the frame round it, `shut` what is there when it is not used."""
    for s, y in r.doors.items():
        r.node = f'door_{s}'
        door(r, r.wall(s), y)
        r.node = f'wall_{s}'
        shut(r, r.wall(s), y, s)
    r.node = 'base'


# ======================================================================================================================== medieval castle

def torch(r, fr, u, y, colour=WARM):
    """An iron wall torch: a plate, an arm, a basket and its flame, 2.35 m up."""
    f = y + 2.35
    r.box('MetalIron', u - 0.08, f - 0.75, 0, u + 0.08, f - 0.3, 0.06, fr)
    r.box('MetalIron', u - 0.03, f - 0.6, 0, u + 0.03, f - 0.52, 0.3, fr)
    r.lathe('PlanksDark', u, 0.3, [(0.05, f - 0.7), (0.08, f - 0.1)], 5, fr=fr)
    r.lathe('MetalIron', u, 0.3, [(0.08, f - 0.22), (0.15, f - 0.02)], 6, fr=fr)
    r.lathe('Fire', u, 0.3, [(0.1, f - 0.06), (0.13, f + 0.08), (0.06, f + 0.28), (0, f + 0.46)], 5, fr=fr)
    r.light(fr(u, f, 0.32), colour)


def heraldry(r, fr, u, y0, y1, w, cloth, charge):
    """A hanging banner, cut to two tails, with a charge on it."""
    m = (y0 + y1) / 2
    r.tube('PlanksDark', [fr(u - w / 2 - 0.12, y1, 0.16), fr(u + w / 2 + 0.12, y1, 0.16)], 0.045, 5)
    pts = [(u - w / 2, y1), (u + w / 2, y1), (u + w / 2, y0), (u, y0 + 0.35), (u - w / 2, y0)]
    for d in (0.13, 0.16):
        r.poly(cloth, [fr(a, b, d) for a, b in (pts[0], pts[1], (u, y1))][:3])
        r.poly(cloth, [fr(a, b, d) for a, b in (pts[0], pts[1], pts[3], pts[4])])
        r.poly(cloth, [fr(a, b, d) for a, b in (pts[1], pts[2], pts[3])])
    if charge == 'cross':
        r.box('ClothGold', u - 0.07, m - 0.42, 0.16, u + 0.07, m + 0.5, 0.18, fr)
        r.box('ClothGold', u - w * 0.3, m + 0.1, 0.16, u + w * 0.3, m + 0.24, 0.18, fr)
    else:
        for k in range(3):
            b = m + 0.4 - 0.36 * k
            r.hexa('ClothGold', [fr(a, c, d) for d in (0.16, 0.18) for a, c in ((u - w * 0.34, b), (u, b - 0.2), (u, b - 0.06), (u - w * 0.34, b + 0.14))])
            r.hexa('ClothGold', [fr(a, c, d) for d in (0.16, 0.18) for a, c in ((u, b - 0.2), (u + w * 0.34, b), (u + w * 0.34, b + 0.14), (u, b - 0.06))])


def castle_door(r, fr, y):
    """A pointed arch of dressed stone on quoined jambs, a portcullis drawn up into it."""
    for s in (-1, 1):
        for k in range(6):
            w = 0.62 if k % 2 else 0.44
            a, b = sorted((s * 1.52, s * (1.52 + w)))
            r.box('KeepLight' if k % 2 else 'KeepDark', a, y + 0.5 * k, 0, b, y + 0.5 * k + 0.48, 0.3, fr)
        a, b = sorted((s * 1.45, s * 2.25))
        r.box('KeepLight', a, y + 3, 0, b, y + 3.18, 0.38, fr)
    r.arch(('KeepLight', 'KeepDark'), fr, 'pointed', 3.1, y + 3.18, 0.42, 0, 0.34, 10)
    for k in range(-3, 4):
        u = k * 0.4
        r.box('MetalIron', u - 0.035, y + 3.35, 0.03, u + 0.035, y + 4.1, 0.1, fr)
        r.taper('MetalIron', u - 0.05, u + 0.05, y + 3.36, y + 3.12, 0.02, 0.11, 0.1, fr)
    r.box('MetalIron', -1.42, y + 3.55, 0.01, 1.42, y + 3.63, 0.12, fr)


def castle_shut(r, fr, y, side):
    """The same arch walled up, with a barred moonlit window in it, or a hearth."""
    r.arch(('KeepLight', 'KeepDark'), fr, 'pointed', 2.6, y + 2.2, 0.4, 0, 0.3, 10)
    for s in (-1, 1):
        a, b = sorted((s * 1.3, s * 1.72))
        for k in range(4):
            r.box('KeepLight' if k % 2 else 'KeepDark', a, y + 0.55 * k, 0, b, y + 0.55 * k + 0.53, 0.3, fr)
    if side in 'ew':
        # A hearth: a hood over a fire behind a grate.
        r.box('DungeonBlock', -1.3, y, 0, 1.3, y + 0.25, 0.4, fr)
        r.taper('KeepDark', -1.25, 1.25, y + 1.7, y + 4.2, 0, 0.42, 0.45, fr)
        for k in range(5):
            r.tube('PlanksDark', [fr(-0.8 + 0.3 * k, y + 0.32, 0.12), fr(-0.35 + 0.22 * k, y + 0.5, 0.3)], 0.08, 5)
        for u, h in ((-0.5, 0.7), (-0.12, 1.05), (0.28, 0.85), (0.62, 0.55)):
            r.lathe('Fire', u, 0.2, [(0.16, y + 0.4), (0.2, y + 0.55), (0.1, y + 0.4 + h * 0.6), (0, y + 0.4 + h)], 5, squash=(1, 0.6), fr=fr)
        r.light(fr(0, y + 1.0, 0.95), WARM)
    else:
        r.box('GlowMoon', -0.5, y + 2.1, 0.0, 0.5, y + 3.6, 0.04, fr)
        r.box('KeepLight', -0.75, y + 1.92, 0, 0.75, y + 2.08, 0.34, fr)
        for k in range(-2, 3):
            r.box('MetalIron', k * 0.22 - 0.03, y + 2.08, 0.1, k * 0.22 + 0.03, y + 3.7, 0.16, fr)
        for h in (2.6, 3.15):
            r.box('MetalIron', -0.55, y + h, 0.1, 0.55, y + h + 0.06, 0.16, fr)
        r.light(fr(0, y + 2.9, 0.6), COLD)


def buttress(r, fr, u, y, top):
    """A wall shaft: a stepped foot, the shaft and a corbel, from which a rib springs."""
    r.taper('KeepDark', u - 0.55, u + 0.55, y, y + 0.55, 0, 0.42, 0.78, fr)
    r.box('KeepLight', u - 0.34, y + 0.5, 0, u + 0.34, top, 0.3, fr)
    r.hexa('KeepDark', [fr(*p) for p in ((u - 0.34, top, 0), (u + 0.34, top, 0), (u + 0.34, top, 0.3), (u - 0.34, top, 0.3), (u - 0.55, top + 0.4, 0), (u + 0.55, top + 0.4, 0), (u + 0.55, top + 0.4, 0.55), (u - 0.55, top + 0.4, 0.55))])


def candles(r, x, y, z, ring, top, n=8):
    """An iron ring of candles hung from the ceiling."""
    r.tube('MetalIron', [(x + ring * math.cos(TAU * k / 16), y, z + ring * math.sin(TAU * k / 16)) for k in range(17)], 0.06, 4)
    for k in range(4):
        a = TAU * (k + 0.5) / 4
        r.chain((x + ring * math.cos(a), y, z + ring * math.sin(a)), (x, y + 1.1, z), 0.045)
    r.chain((x, y + 1.1, z), (x, top, z), 0.06)
    for k in range(n):
        a = TAU * k / n
        c = (x + ring * math.cos(a), z + ring * math.sin(a))
        r.lathe('MetalIron', *c, [(0.12, y + 0.04), (0.14, y + 0.09)], 6)
        r.lathe('Bone', *c, [(0.05, y + 0.08), (0.045, y + 0.34)], 5)
        r.lathe('Fire', *c, [(0.03, y + 0.35), (0.05, y + 0.42), (0, y + 0.58)], 4)
    r.light((x, y + 0.3, z), WARM)


def bones(r, c, turn=0.0, slump=0.0):
    """A sitting skeleton, its back to the way it faces from: skull, ribs, spine, arms and legs."""
    x, y, z = c
    cs, sn = math.cos(turn), math.sin(turn)
    p = lambda a, h, b: (x + a * cs + b * sn, y + h, z - a * sn + b * cs)
    r.tube('Bone', [p(0, 0.08, 0), p(0, 0.35, -0.06), p(slump * 0.5, 0.72, 0.02)], 0.045, 4)
    r.rock('Bone', p(slump, 0.92, 0.1), (0.13, 0.15, 0.15), 3, 1, 0.1)
    for s in (-1, 1):
        r.box('BoneDark', -0.03, -0.03, 0, 0.03, 0.03, 0.02, lambda a, h, b, s=s: p(slump + s * 0.05 + a, 0.94 + h, 0.24 + b))
        for k in range(3):
            h = 0.4 + 0.12 * k
            r.tube('Bone', [p(0, h, -0.05), p(s * 0.17, h - 0.02, 0.02), p(s * 0.1, h - 0.06, 0.16)], 0.024, 3)
        r.tube('Bone', [p(s * 0.17 + slump * 0.4, 0.66, 0), p(s * 0.3, 0.36, 0.08), p(s * 0.26, 0.06, 0.3)], 0.03, 4)
        r.tube('Bone', [p(s * 0.09, 0.08, 0), p(s * 0.2, 0.34, 0.36), p(s * 0.18, 0.03, 0.66)], 0.04, 4)


def gibbet(r, x, y, z, top, body=True):
    """A hanging iron cage, and who was left in it: its foot at `y`."""
    n = 6
    for h, w in ((y, 0.42), (y + 0.75, 0.5), (y + 1.45, 0.4)):
        r.tube('MetalIron', [(x + w * math.cos(TAU * k / n), h, z + w * math.sin(TAU * k / n)) for k in range(n + 1)], 0.045, 4)
    for k in range(n):
        a = TAU * k / n
        r.tube('MetalIron', [(x + w * math.cos(a), h, z + w * math.sin(a)) for h, w in ((y, 0.42), (y + 0.75, 0.5), (y + 1.45, 0.4), (y + 1.8, 0.04))], 0.03, 3)
    r.lathe('MetalIron', x, z, [(0.42, y - 0.03), (0.42, y + 0.02)], n, turn=0)
    r.chain((x, y + 1.8, z), (x, top, z), 0.06)
    if body:
        bones(r, (x, y + 0.03, z - 0.1), r.rng.random() * TAU, 0.1)


def gaol():
    """The gaol: four barred cells, one at each corner, round a vaulted crossing with a drain in its floor."""
    r = Room('gaol', 'castle')
    parts(r, castle_door, castle_shut)
    for s, fr, runs in each_wall(r):
        for a, b in runs:
            m = 5.9 if a > 0 else -5.9
            r.box('KeepDark', a, 0, 0, b, 0.42, 0.12, fr)
            r.box('KeepLight', a, 3.5, 0, b, 3.72, 0.16, fr)
            buttress(r, fr, m, 0, 3.72)
        # Shackles by each doorway.
        for u in (-4.5, 4.5):
            for k in (-0.28, 0.28):
                r.box('MetalIron', u + k - 0.07, 2.0, 0, u + k + 0.07, 2.14, 0.07, fr)
                r.chain(fr(u + k, 2.05, 0.1), fr(u + k * 1.3, 1.45, 0.12), 0.05)
                r.tube('MetalIron', [fr(u + k * 1.3 + 0.1 * math.cos(TAU * j / 8), 1.35 + 0.1 * math.sin(TAU * j / 8), 0.12) for j in range(9)], 0.028, 3)
    # The cells: a stone frame and a front of bars on each side that shows, a straw bed, a slit of moonlight, and who is left.
    for sx, sz in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
        far = lambda a, y, b, sx=sx, sz=sz: (sx * (12 - a), y, sz * (12 - b))
        for fr in (lambda u, y, d, far=far: far(u, y, 4 - d), lambda u, y, d, far=far: far(4 - d, y, u)):
            r.box('DungeonBlock', 0, 2.75, 0, 4, 6, 0.4, fr)
            r.box('KeepLight', 0, 2.62, -0.08, 4, 2.86, 0.48, fr)
            r.box('KeepDark', 0, 0, 0, 4, 0.16, 0.4, fr)
            r.box('KeepLight', 3.5, 0, -0.02, 4.02, 2.7, 0.5, fr)
            r.box('KeepDark', 0, 0, 0, 0.35, 2.7, 0.4, fr)
            for k in range(8):
                u = 0.62 + 0.39 * k
                r.box('MetalIron', u - 0.04, 0.16, 0.14, u + 0.04, 2.65, 0.22, fr)
            for h in (0.75, 1.95):
                r.box('MetalIron', 0.35, h, 0.11, 3.5, h + 0.08, 0.25, fr)
            # The lock.
            r.box('MetalIron', 1.6, 1.05, 0.06, 1.95, 1.45, 0.28, fr)
        for k in range(16):
            a, b, t = 0.5 + r.rng.random() * 2.4, 0.5 + r.rng.random() * 2.2, r.rng.random() * TAU
            r.tube('PlanksStraw', [far(a - 0.4 * math.cos(t), 0.05, b - 0.4 * math.sin(t)), far(a + 0.4 * math.cos(t), 0.09, b + 0.4 * math.sin(t))], 0.03, 3)
        r.box('GlowMoon', 1.5, 1.9, 0, 1.75, 2.5, 0.03, lambda u, y, d, far=far: far(u, y, d))
        r.light(far(1.9, 1.9, 1.7), COLD)
        if sx * sz > 0:
            bones(r, far(1.7, 0, 0.55), math.pi if sz > 0 else 0, 0.12)
        else:
            r.lathe('PlanksDark', *[far(0.9, 0, 0.9)[i] for i in (0, 2)], [(0.24, 0), (0.3, 0.5), (0.26, 0.5), (0.22, 0.1)], 8)
            r.rock('Bone', far(2.2, 0.12, 1.2), (0.14, 0.15, 0.16), 5, 1, 0.12)
            r.tube('Bone', [far(1.6, 0.05, 1.7), far(2.3, 0.07, 1.9)], 0.045, 4)
    # The crossing's piers: a chamfered shaft on a stepped foot, a torch on each inner face, ribs from their heads.
    for p in ('ne', 'nw', 'se', 'sw'):
        x, z = r.block(f'pier-{p}')
        sq = math.pi / 4
        r.lathe('KeepDark', x, z, [(1.4, 0), (1.4, 0.35), (1.2, 0.6)], 4, sq)
        r.lathe('KeepLight', x, z, [(0.95, 0.55), (0.95, 3.4)], 8)
        r.lathe('KeepDark', x, z, [(0.98, 3.35), (1.4, 3.8)], 4, sq)
        r.lathe('KeepLight', x, z, [(1.4, 3.8), (1.4, 4.02), (0.9, 6)], 4, sq)
        for w in (0.9, 2.6):
            r.lathe('MetalIron', x, z, [(1.0, w), (1.0, w + 0.1)], 8)
        ax, az = -math.copysign(1, x), -math.copysign(1, z)
        torch(r, lambda u, y, d, x=x, z=z, az=az: (x + u, y, z + az * (0.88 + d)), 0, 0)
    for s in (-1, 1):
        for a in (0, 1):
            fr = (lambda u, y, d, s=s: (u, y, s * 5 + d - 0.35)) if a else (lambda u, y, d, s=s: (s * 5 + d - 0.35, y, u))
            # A low four-centred arch from pier to pier.
            n = 12
            for k in range(n):
                u0, u1 = lerp(-4.1, 4.1, k / n), lerp(-4.1, 4.1, (k + 1) / n)
                h = lambda u: 3.9 + 1.35 * math.sqrt(max(0, 1 - (u / 4.15) ** 2))
                m = 'KeepLight' if k % 2 else 'KeepDark'
                r.hexa(m, [fr(*q) for d in (0, 0.7) for q in ((u0, h(u0), d), (u1, h(u1), d), (u1, h(u1) + 0.42, d), (u0, h(u0) + 0.42, d))])
                r.hexa('DungeonBlock', [fr(*q) for d in (0.12, 0.58) for q in ((u0, h(u0) + 0.42, d), (u1, h(u1) + 0.42, d), (u1, 6, d), (u0, 6, d))])
    for s in (-1, 1):
        r.tube('KeepLight', [(s * lerp(-4.4, 4.4, k / 10), 4.1 + 1.65 * math.sin(math.pi * k / 10), lerp(-4.4, 4.4, k / 10)) for k in range(11)], 0.2, 4)
    candles(r, 0, 4.15, 0, 0.95, 5.7)
    gibbet(r, 0, 3.35, 8.6, 6), gibbet(r, -8.6, 3.35, 0, 6), gibbet(r, 8.7, 3.45, 0.4, 6, False), gibbet(r, 0.3, 3.45, -8.7, 6)
    # The drain: an iron grate over the dark, flush in the floor.
    r.lathe('BoneDark', 0, 0, [(1.1, 0.012), (1.1, 0.014)], 12)
    r.tube('MetalIron', [(1.12 * math.cos(TAU * k / 12), 0.0, 1.12 * math.sin(TAU * k / 12)) for k in range(13)], 0.05, 4)
    for k in range(-3, 4):
        w = math.sqrt(1.12 ** 2 - (k * 0.3) ** 2)
        r.box('MetalIron', -w, 0, k * 0.3 - 0.04, w, 0.04, k * 0.3 + 0.04)
    return r


def knight(r, fr, u, y):
    """A stone knight in half relief on a corbel, his hands on his sword."""
    b = y
    r.taper('KeepDark', u - 0.55, u + 0.55, b + 0.35, b, 0, 0.42, 0.4, fr)
    for s in (-1, 1):
        r.box('KeepLight', u + s * 0.17 - 0.12, b + 0.35, 0.05, u + s * 0.17 + 0.12, b + 1.2, 0.3, fr)
        r.tube('KeepLight', [fr(u + s * 0.42, b + 1.95, 0.2), fr(u + s * 0.46, b + 1.55, 0.26), fr(u + s * 0.06, b + 1.4, 0.38)], 0.1, 5)
        r.rock('KeepDark', fr(u + s * 0.4, b + 2.0, 0.2), (0.17, 0.14, 0.15), 2, 1, 0.05)
    r.taper('KeepDark', u - 0.4, u + 0.4, b + 0.8, b + 1.3, 0.03, 0.34, 0.8, fr)
    r.taper('KeepLight', u - 0.28, u + 0.28, b + 1.25, b + 2.05, 0.03, 0.3, 1.25, fr)
    r.lathe('KeepLight', u, 0.2, [(0.16, b + 2.05), (0.2, b + 2.25), (0.18, b + 2.45), (0, b + 2.62)], 7, fr=fr)
    r.box('BoneDark', u - 0.13, b + 2.27, 0.3, u + 0.13, b + 2.32, 0.41, fr)
    r.box('MetalIron', u - 0.045, b + 0.38, 0.36, u + 0.045, b + 1.4, 0.41, fr)
    r.box('MetalIron', u - 0.2, b + 1.42, 0.35, u + 0.2, b + 1.5, 0.42, fr)


def lancet(r, fr, u, y, w, h, glass, d=0.0):
    """A tall pointed window of coloured glass, leaded, in a stone frame."""
    c = Room.curve('pointed', w, y + h, 8)
    r.poly(glass[0], [fr(u - w / 2, y, d + 0.03), fr(u + w / 2, y, d + 0.03), fr(u + w / 2, y + h * 0.5, d + 0.03), fr(u - w / 2, y + h * 0.5, d + 0.03)])
    r.poly(glass[1], [fr(u - w / 2, y + h * 0.5, d + 0.03), fr(u + w / 2, y + h * 0.5, d + 0.03), fr(u + w / 2, y + h, d + 0.03), fr(u - w / 2, y + h, d + 0.03)])
    r.poly(glass[2], [fr(u + p[0], p[1], d + 0.03) for p, _ in c])
    r.arch(('KeepLight', 'KeepDark'), fr, 'pointed', w, y + h, 0.2, d, d + 0.2, 8, u)
    for s in (-1, 1):
        a, b = sorted((u + s * w / 2, u + s * (w / 2 + 0.2)))
        r.box('KeepLight', a, y, d, b, y + h, d + 0.2, fr)
    r.box('KeepLight', u - w / 2 - 0.28, y - 0.16, d, u + w / 2 + 0.28, y, d + 0.28, fr)
    r.box('MetalIron', u - 0.03, y, d + 0.03, u + 0.03, y + h + w * 0.6, d + 0.08, fr)
    for k in range(1, 5):
        v = y + h * k / 4.6
        r.box('MetalIron', u - w / 2, v, d + 0.03, u + w / 2, v + 0.05, d + 0.08, fr)


def crypt():
    """The crypt: a ribbed vault on four clustered columns, tombs in the face of a raised choir, stone knights and coloured glass over it."""
    r = Room('crypt', 'castle')
    parts(r, castle_door, castle_shut)
    top = r.top
    for s, fr, runs in each_wall(r):
        for a, b in runs:
            for u0, u1 in zip(steps(a, b, 1.0), steps(a, b, 1.0)[1:]):
                y = max(r.wall_floor(s, u0 + 0.05), r.wall_floor(s, u1 - 0.05))
                r.box('KeepDark', u0, min(y, r.wall_floor(s, (u0 + u1) / 2)), 0, u1, y + 0.4, 0.12, fr)
            r.box('KeepLight', a, 5.1, 0, b, 5.35, 0.18, fr)
    for s, us in (('s', (-9.2, 9.2)), ('e', (-10, 2)), ('w', (-10, 2))):
        fr = r.wall(s)
        for u in us:
            if abs(u) >= BAY:
                buttress(r, fr, u, 0, 4.4)
        for u in ((-6, 6) if s == 's' else (-6.2,)):
            heraldry(r, fr, u, 2.3, 4.95, 1.25, 'ClothRed' if s == 's' else 'ClothBlue', 'cross' if s == 's' else 'bars')
    for s in 'ew':
        torch(r, r.wall(s), -8, 0), torch(r, r.wall(s), -4.2, 0)
        torch(r, r.wall(s), 10.8, 2)
    torch(r, r.wall('s'), -4, 0), torch(r, r.wall('s'), 4, 0)
    n = r.wall('n')
    for s in (-1, 1):
        knight(r, n, s * 4.0, 2), knight(r, n, s * 8.6, 2)
        lancet(r, n, s * 6.3, 4.0, 1.3, 2.0, ('GlowRuby', 'GlowAmber', 'GlowMoon') if s < 0 else ('GlowMoon', 'GlowRuby', 'GlowAmber'))
        lancet(r, n, s * 10.9, 4.0, 1.3, 2.0, ('GlowAmber', 'GlowMoon', 'GlowRuby') if s < 0 else ('GlowRuby', 'GlowAmber', 'GlowMoon'))
        r.light(n(s * 6.3, 4.8, 1.0), '#ff8a70' if s < 0 else COLD)
        r.light(n(s * 10.9, 4.8, 1.0), AMBER)
    # The choir's face: tombs under low arches, a skull in each.
    face = lambda u, y, d: (u, y, 7 - d)
    r.box('KeepLight', -9, 1.78, 0, 9, 2.0, 0.16, face)
    r.box('KeepDark', -9, 0, 0, 9, 0.22, 0.2, face)
    for k in range(7):
        u = (k - 3) * 2.55
        r.box('BoneDark', u - 0.85, 0.22, 0, u + 0.85, 1.2, 0.02, face)
        r.arch(('KeepLight', 'KeepDark'), face, 'round', 1.7, 0.75, 0.2, 0, 0.18, 8, u)
        for s in (-1, 1):
            a, b = sorted((u + s * 0.85, u + s * 1.05))
            r.box('KeepLight', a, 0.2, 0, b, 0.77, 0.18, face)
        for j in range(3 if k % 2 else 2):
            q = u - 0.42 + 0.42 * j
            r.rock('Bone', face(q, 0.38, 0.14), (0.17, 0.18, 0.17), k * 3 + j, 1, 0.12)
            for e in (-1, 1):
                r.box('BoneDark', q + e * 0.07 - 0.035, 0.36, 0.28, q + e * 0.07 + 0.035, 0.43, 0.32, face)
    # The columns: a drum with four shafts about it, a leafed head, and the ribs of the vault between them.
    cols = {}
    for p in ('ne', 'nw', 'se', 'sw'):
        x, z = cols[p] = r.block(f'column-{p}')
        r.lathe('KeepDark', x, z, [(1.38, 0), (1.38, 0.3), (1.15, 0.55), (1.15, 0.7)], 8)
        r.lathe('KeepLight', x, z, [(0.7, 0.65), (0.66, 4.3)], 8)
        for k in range(4):
            a = TAU * k / 4
            r.lathe('KeepDark', x + 0.72 * math.cos(a), z + 0.72 * math.sin(a), [(0.22, 0.65), (0.2, 4.3)], 6)
        r.lathe('KeepLight', x, z, [(0.95, 4.2), (0.92, 4.4), (1.35, 4.95), (1.4, 5.15)], 8)
        r.lathe('KeepDark', x, z, [(1.0, 2.4), (1.0, 2.55)], 8)
    rib = lambda a, b, h, w=0.17: r.tube('KeepLight', [(lerp(a[0], b[0], k / 12), 5.05 + h * math.sin(math.pi * k / 12) ** 0.7, lerp(a[1], b[1], k / 12)) for k in range(13)], w, 4)
    for a, b in (('ne', 'nw'), ('se', 'sw'), ('ne', 'se'), ('nw', 'sw')):
        rib(cols[a], cols[b], 2.6, 0.24)
    for a, b in (('ne', 'sw'), ('nw', 'se')):
        rib(cols[a], cols[b], 2.8)
    r.lathe('ClothGold', 0, -4, [(0, 7.45), (0.45, 7.65), (0.5, 7.9)], 8)
    for p, (x, z) in cols.items():
        sx, sz = math.copysign(1, x), math.copysign(1, z)
        rib((x, z), (sx * 13, z), 2.0)
        rib((x, z), (x, 13 if sz > 0 else -13), 2.2)
        rib((x, z), (sx * 13, 13 if sz > 0 else -13), 2.5, 0.14)
    candles(r, 0, 5.0, -4, 1.3, 7.7, 10)
    candles(r, 0, 5.8, 9.6, 0.9, 7.9, 6)
    # A worn memorial slab let into the floor before the choir.
    r.box('KeepDark', -1.1, 0, -6.3, 1.1, 0.03, -1.7)
    r.box('KeepLight', -0.9, 0, -6.1, 0.9, 0.045, -1.9)
    r.box('KeepDark', -0.1, 0, -5.7, 0.1, 0.055, -2.3), r.box('KeepDark', -0.55, 0, -3.5, 0.55, 0.055, -3.3)
    return r

# ------------------------------------------------------------------------------------------------ castle showpieces (docs/plans/castle-dungeon.md)

def dressed_walls(r, string=3.55, shafts=None, torches=None):
    """What every showpiece's walls have: a plinth that follows the floor, a string course, a corbelled cornice; `shafts` and `torches`: where, by side."""
    for s, fr, runs in each_wall(r):
        h = r.half_of(s)
        for a, b in runs:
            us = steps(a, b, 1.0)
            for u0, u1 in zip(us, us[1:]):
                y = max(r.wall_floor(s, u0 + 0.05), r.wall_floor(s, u1 - 0.05))
                r.box('KeepDark', u0, min(y, r.wall_floor(s, (u0 + u1) / 2)), 0, u1, y + 0.4, 0.13, fr)
                r.box('KeepLight', u0, y + string, 0, u1, y + string + 0.2, 0.17, fr)
        r.box('KeepLight', -h, r.top - 0.3, 0, h, r.top, 0.3, fr)
        for u in steps(-h + 0.5, h - 0.5, 1.0):
            r.taper('KeepDark', u - 0.16, u + 0.16, r.top - 0.3, r.top - 0.68, 0, 0.26, 0.45, fr)
        for u in (shafts or {}).get(s, ()):
            buttress(r, fr, u, r.wall_floor(s, u), r.top - 2.3)
        for u in (torches or {}).get(s, ()):
            torch(r, fr, u, r.wall_floor(s, u))


def side_of(r, bid, side):
    """The frame of a Platform's or a Block's side: along it (from its middle), up, and out of it; and half its length."""
    q = r.brushes[bid]['rect']
    mx, mz = (q['x0'] + q['x1']) / 2, (q['z0'] + q['z1']) / 2
    fr = {'n': lambda u, y, d: (mx + u, y, q['z1'] + d), 's': lambda u, y, d: (mx + u, y, q['z0'] - d), 'e': lambda u, y, d: (q['x1'] + d, y, mz + u), 'w': lambda u, y, d: (q['x0'] - d, y, mz + u)}[side]
    return fr, (q['x1'] - q['x0'] if side in 'ns' else q['z1'] - q['z0']) / 2


def ledge(r, bid, side, gaps=(), cells=None):
    """A Platform's face: a plinth, a nosing and pilasters, but in `gaps` (u0, u1: a stair's); `cells`: what fills its bays, bars or bones."""
    at_edge, h = side_of(r, bid, side)
    # Out of the face as the map's model draws it, 15 cm before the Platform's edge.
    fr = lambda u, y, d: at_edge(u, y, d + 0.15)
    y = r.brushes[bid]['top']
    runs, at = [], -h
    for a, b in sorted(gaps):
        runs.append((at, a))
        at = b
    runs.append((at, h))
    for a, b in runs:
        if b - a < 0.3:
            continue
        r.box('KeepDark', a, 0, 0, b, 0.24, 0.16, fr)
        r.box('KeepLight', a, y - 0.22, 0, b, y + 0.02, 0.2, fr)
        us = steps(a, b, 2.0)
        for k, u in enumerate(us):
            c = min(max(u, a + 0.16), b - 0.16)
            r.box('KeepLight', c - 0.16, 0.2, 0, c + 0.16, y - 0.2, 0.14, fr)
            if k == 0 or not cells:
                continue
            m, w = (us[k - 1] + u) / 2, (u - us[k - 1]) / 2 - 0.2
            r.box('BoneDark', m - w, 0.24, 0, m + w, y - 0.3, 0.02, fr)
            if cells == 'bars':
                for j in range(5):
                    v = m - w + 2 * w * (j + 0.5) / 5
                    r.box('MetalIron', v - 0.03, 0.22, 0.07, v + 0.03, y - 0.2, 0.13, fr)
                r.box('MetalIron', m - w, 0.95, 0.05, m + w, 1.02, 0.15, fr)
            else:
                for j in range(4):
                    r.rock('Bone', fr(m - w * 0.7 + w * 0.47 * j, 0.4 + 0.02 * (j % 2), 0.13), (0.15, 0.16, 0.14), k * 5 + j, 1, 0.12)
                for j in range(5):
                    r.tube('BoneOld', [fr(m - w * 0.8 + 0.1 * j, 0.68 + 0.13 * j, 0.1), fr(m + w * 0.8 - 0.07 * j, 0.7 + 0.13 * j, 0.12)], 0.05, 4)


def cheeks(r, bid, both='01'):
    """A stair's two side walls: a sloped coping a hand over the steps."""
    q, up = r.brushes[bid]['rect'], r.brushes[bid]['up']
    lo, hi = r.brushes[bid]['lo'], r.brushes[bid]['hi']
    along = (q['z0'], q['z1']) if up in 'ns' else (q['x0'], q['x1'])
    a, b = along if up in 'ne' else along[::-1]
    for k, (e, o) in enumerate(((q['x0'], -1), (q['x1'], 1)) if up in 'ns' else ((q['z0'], -1), (q['z1'], 1))):
        if str(k) not in both:
            continue
        # From where the stair stands a step high: before that it would be in the way of a Fighter on the floor.
        (t0, y0), (t1, y1) = ((t, lerp(lo, hi, t)) for t in (0.17, 0.985))
        p = lambda t, y, d, e=e, o=o: (e + o * d, y, lerp(a, b, t)) if up in 'ns' else (lerp(a, b, t), y, e + o * d)
        r.hexa('KeepDark', [p(t0, 0, 0), p(t1, 0, 0), p(t1, 0, 0.26), p(t0, 0, 0.26), p(t0, y0, 0), p(t1, y1, 0), p(t1, y1, 0.26), p(t0, y0, 0.26)])
        r.hexa('KeepLight', [p(t0, y0, 0.01), p(t1, y1, 0.01), p(t1, y1, 0.32), p(t0, y0, 0.32), p(t0, y0 + 0.2, 0.01), p(t1, y1 + 0.2, 0.01), p(t1, y1 + 0.2, 0.32), p(t0, y0 + 0.2, 0.32)])


def pier(r, bid, head=4.3, foot=0.0, stone='KeepLight'):
    """A square pier with a stepped foot and a corbelled head."""
    x, z = r.block(bid)
    sq = math.pi / 4
    r.lathe('KeepDark', x, z, [(1.55, foot), (1.55, foot + 0.35), (1.35, foot + 0.6)], 4, sq)
    r.lathe(stone, x, z, [(1.2, foot + 0.55), (1.2, head)], 4, sq)
    for k in range(4):
        a = TAU * k / 4 + sq
        r.lathe('KeepDark', x + 1.12 * math.cos(a), z + 1.12 * math.sin(a), [(0.18, foot + 0.6), (0.18, head)], 6)
    r.lathe('KeepLight', x, z, [(1.3, head - 0.1), (1.45, head + 0.12), (1.5, head + 0.4)], 4, sq)
    r.lathe('KeepDark', x, z, [(1.45, head + 0.4), (1.2, r.top)], 4, sq)
    return x, z


def column(r, bid, head=4.3):
    """The crypt's clustered column."""
    x, z = r.block(bid)
    r.lathe('KeepDark', x, z, [(1.38, 0), (1.38, 0.3), (1.15, 0.55), (1.15, 0.7)], 8)
    r.lathe('KeepLight', x, z, [(0.7, 0.65), (0.66, head)], 8)
    for k in range(4):
        a = TAU * k / 4
        r.lathe('KeepDark', x + 0.72 * math.cos(a), z + 0.72 * math.sin(a), [(0.22, 0.65), (0.2, head)], 6)
    r.lathe('KeepLight', x, z, [(0.95, head - 0.1), (0.92, head + 0.1), (1.35, head + 0.65), (1.4, head + 0.85)], 8)
    r.lathe('KeepDark', x, z, [(1.0, 2.4), (1.0, 2.55)], 8)
    r.lathe('KeepLight', x, z, [(1.2, head + 0.85), (0.8, r.top)], 8)
    return x, z


def vault(r, a, b, y, rise, w=0.2, mats=('KeepLight', 'KeepDark')):
    """A rib of voussoirs, turn about, from `a` to `b` (x, z), springing at `y`."""
    n = 14
    p = lambda k: (lerp(a[0], b[0], k / n), y + rise * math.sin(math.pi * k / n) ** 0.7, lerp(a[1], b[1], k / n))
    for k in range(n):
        r.tube(mats[k % 2], [p(k), p(k + 1)], w + 0.02 * (k % 2), 4)


def plank_table(r, bid):
    """A trestle table along Rail `bid`, laid: boards, trestles, plates, cups and candles."""
    a, b = r.brushes[bid]['a'], r.brushes[bid]['b']
    along = a['x'] != b['x']
    m = (a['z'] if along else a['x'])
    u0, u1 = (a['x'], b['x']) if along else (a['z'], b['z'])
    fr = (lambda u, y, d: (u, y, m + d)) if along else (lambda u, y, d: (m + d, y, u))
    r.box('PlanksDark', u0 - 0.03, 0.02, -0.145, u1 + 0.03, 1.02, 0.145, fr)
    r.box('PlanksDark', u0 - 0.2, 0.98, -0.42, u1 + 0.2, 1.1, 0.42, fr)
    r.box('ClothRed', u0 - 0.22, 1.1, -0.17, u1 + 0.22, 1.12, 0.17, fr)
    for u in steps(u0 + 0.2, u1 - 0.2, 1.8):
        r.box('PlanksDark', u - 0.09, 0, -0.38, u + 0.09, 0.14, 0.38, fr)
        for s in (-1, 1):
            r.hexa('PlanksDark', [fr(*q) for q in ((u - 0.07, 0.1, s * 0.3 - 0.06), (u + 0.07, 0.1, s * 0.3 - 0.06), (u + 0.07, 0.1, s * 0.3 + 0.06), (u - 0.07, 0.1, s * 0.3 + 0.06), (u - 0.07, 0.98, s * 0.12 - 0.06), (u + 0.07, 0.98, s * 0.12 - 0.06), (u + 0.07, 0.98, s * 0.12 + 0.06), (u - 0.07, 0.98, s * 0.12 + 0.06))])
    for k, u in enumerate(steps(u0 + 0.3, u1 - 0.3, 0.75)):
        s = 1 if k % 2 else -1
        x, _, z = fr(u, 0, s * 0.27)
        r.lathe('MetalBlade', x, z, [(0.09, 1.1), (0.14, 1.14)], 7)
        if k % 3 == 0:
            r.rock('PlanksStraw', (x, 1.2, z), (0.12, 0.08, 0.1), k, 1, 0.2)
        x, _, z = fr(u + 0.3, 0, s * 0.3)
        r.lathe('ClothGold' if k % 2 else 'MetalIron', x, z, [(0.05, 1.1), (0.025, 1.18), (0.065, 1.24), (0.06, 1.34)], 6)
    c = (u0 + u1) / 2
    for u in (c - 1.0, c + 1.0):
        x, _, z = fr(u, 0, 0)
        r.lathe('MetalIron', x, z, [(0.13, 1.12), (0.03, 1.16), (0.03, 1.4), (0.12, 1.45)], 6)
        r.lathe('Bone', x, z, [(0.045, 1.45), (0.04, 1.7)], 5)
        r.lathe('Fire', x, z, [(0.03, 1.7), (0.05, 1.77), (0, 1.93)], 4)
    r.light(fr(c, 1.9, 0), WARM)


def cask(r, c, rad, length, along='z', tap=False):
    """A cask on its side: staves swelling to the middle, iron hoops, its head."""
    n = 10
    x, y, z = c
    p = lambda a, t, q: (x + q * math.cos(a), y + q * math.sin(a), z + t) if along == 'z' else (x + t, y + q * math.sin(a), z + q * math.cos(a))
    ts = [(-0.5, 0.82), (-0.2, 0.98), (0.2, 0.98), (0.5, 0.82)]
    for (t0, q0), (t1, q1) in zip(ts, ts[1:]):
        for k in range(n):
            a, b = TAU * k / n, TAU * (k + 1) / n
            r.poly('PlanksDark', [p(a, t0 * length, q0 * rad), p(b, t0 * length, q0 * rad), p(b, t1 * length, q1 * rad), p(a, t1 * length, q1 * rad)])
    for t in (-0.42, -0.2, 0.2, 0.42):
        q = (0.87 if abs(t) > 0.3 else 0.98) * rad + 0.02
        for k in range(n):
            a, b = TAU * k / n, TAU * (k + 1) / n
            r.poly('MetalIron', [p(a, t * length - 0.04, q), p(b, t * length - 0.04, q), p(b, t * length + 0.04, q), p(a, t * length + 0.04, q)])
    for s in (-1, 1):
        r.poly('PlanksStraw', [p(TAU * k / n, s * 0.46 * length, 0.84 * rad) for k in range(n)])
        if tap:
            r.tube('ClothGold', [p(-math.pi / 2, s * 0.46 * length, 0.5 * rad), p(-math.pi / 2, s * (0.46 * length + 0.16), 0.5 * rad)], 0.04, 5)


def sarcophagus(r, bid):
    """A stone coffin along Rail `bid`, its dead carved on the lid."""
    a, b = r.brushes[bid]['a'], r.brushes[bid]['b']
    x, z = (a['x'] + b['x']) / 2, a['z']
    r.box('KeepDark', x - 1.15, 0, z - 0.42, x + 1.15, 0.16, z + 0.42)
    r.box('KeepLight', x - 1.05, 0.14, z - 0.36, x + 1.05, 0.95, z + 0.36)
    for s in (-1, 1):
        for k in range(4):
            r.box('KeepDark', x - 0.95 + 0.5 * k, 0.28, min(z + s * 0.36, z + s * 0.39), x - 0.6 + 0.5 * k, 0.82, max(z + s * 0.36, z + s * 0.39))
    r.box('KeepDark', x - 1.15, 0.95, z - 0.42, x + 1.15, 1.08, z + 0.42)
    r.box('KeepLight', x - 0.85, 1.08, z - 0.15, x - 0.1, 1.22, z - 0.02), r.box('KeepLight', x - 0.85, 1.08, z + 0.02, x - 0.1, 1.22, z + 0.15)
    r.box('KeepLight', x - 0.1, 1.08, z - 0.22, x + 0.6, 1.32, z + 0.22)
    r.rock('KeepLight', (x + 0.78, 1.22, z), (0.16, 0.15, 0.14), 3, 1, 0.05)
    r.box('MetalIron', x - 0.6, 1.3, z - 0.03, x + 0.45, 1.36, z + 0.03), r.box('MetalIron', x + 0.22, 1.3, z - 0.16, x + 0.3, 1.37, z + 0.16)


def weapons(r, fr0, u0, y0, w0=2.0, big=1.0):
    """A rack on the wall: two bars, and swords, axes and a round shield hung on them, `big` times over."""
    fr = lambda a, b, d: fr0(u0 + a * big, y0 + b * big, d)
    u, y, w = 0, 0, w0 / big
    for h in (1.0, 2.1):
        r.box('PlanksDark', u - w / 2, y + h, 0, u + w / 2, y + h + 0.12, 0.12, fr)
    n = int(w / 0.42)
    for k in range(n):
        v = u - w / 2 + w * (k + 0.5) / n
        if k == n // 2:
            for q0, q1, d, m in ((0.42, 0.36, 0.2, 'MetalIron'), (0.36, 0.1, 0.24, 'ClothRed'), (0.1, 0.0, 0.32, 'MetalBlade')):
                ring = lambda q, dd: [fr(v + q * math.cos(TAU * j / 10), y + 1.62 + q * math.sin(TAU * j / 10), dd) for j in range(10)]
                a, b = ring(q0, d), ring(max(q1, 0.01), d + 0.05)
                for j in range(10):
                    r.poly(m, (a[j], a[(j + 1) % 10], b[(j + 1) % 10], b[j]))
        elif k % 2:
            r.box('PlanksDark', v - 0.03, y + 0.5, 0.13, v + 0.03, y + 2.5, 0.19, fr)
            r.hexa('MetalBlade', [fr(v + a, y + b, d) for d in (0.14, 0.18) for a, b in ((0.02, 2.05), (0.3, 1.9), (0.3, 2.5), (0.02, 2.35))])
        else:
            r.hexa('MetalBlade', [fr(v + a, y + b, d) for d in (0.14, 0.17) for a, b in ((-0.04, 0.75), (0.0, 0.62), (0.05, 2.0), (-0.05, 2.0))])
            r.box('MetalIron', v - 0.16, y + 2.0, 0.12, v + 0.16, y + 2.07, 0.2, fr)
            r.box('PlanksDark', v - 0.03, y + 2.07, 0.13, v + 0.03, y + 2.35, 0.19, fr)


def armour(r, fr, u, y):
    """A suit of plate on its stand: greaves, faulds, a breastplate with its pauldrons, a crested helm."""
    r.box('PlanksDark', u - 0.3, y, 0.02, u + 0.3, y + 0.1, 0.42, fr), r.box('PlanksDark', u - 0.04, y, 0.16, u + 0.04, y + 1.6, 0.24, fr)
    for s in (-1, 1):
        r.taper('MetalBlade', u + s * 0.16 - 0.09, u + s * 0.16 + 0.09, y + 0.85, y + 0.1, 0.08, 0.32, 0.75, fr)
        r.rock('MetalIron', fr(u + s * 0.33, y + 1.52, 0.2), (0.15, 0.12, 0.13), 2, 1, 0.05)
        r.tube('MetalBlade', [fr(u + s * 0.36, y + 1.45, 0.2), fr(u + s * 0.4, y + 1.1, 0.22), fr(u + s * 0.34, y + 0.8, 0.28)], 0.07, 5)
    r.taper('MetalIron', u - 0.3, u + 0.3, y + 0.75, y + 1.05, 0.03, 0.38, 0.75, fr), r.taper('MetalBlade', u - 0.3, u + 0.3, y + 1.6, y + 1.0, 0.03, 0.38, 0.7, fr)
    r.lathe('MetalBlade', u, 0.2, [(0.12, y + 1.62), (0.16, y + 1.75), (0.15, y + 1.95), (0, y + 2.1)], 8, fr=fr)
    r.box('KeepShade', u - 0.12, y + 1.8, 0.33, u + 0.12, y + 1.84, 0.37, fr), r.box('ClothRed', u - 0.025, y + 2.0, 0.08, u + 0.025, y + 2.3, 0.3, fr)


def cell_front(r, fr, h, y, top):
    """A front of bars `2h` wide in a stone frame, to `top`: the gaol's."""
    r.box('DungeonBlock', -h, y + 2.75, -0.35, h, top, 0.02, fr)
    r.box('KeepLight', -h, y + 2.6, -0.3, h, y + 2.84, 0.1, fr)
    r.box('KeepDark', -h, y, -0.3, h, y + 0.16, 0.06, fr)
    for s in (-1, 1):
        a, b = sorted((s * h, s * (h - 0.45)))
        r.box('KeepLight', a, y, -0.35, b, y + 2.65, 0.08, fr)
    n = max(3, round((2 * h - 0.9) / 0.4))
    for k in range(n):
        u = -h + 0.45 + (2 * h - 0.9) * (k + 0.5) / n
        r.box('MetalIron', u - 0.04, y + 0.16, -0.2, u + 0.04, y + 2.65, -0.12, fr)
    for v in (0.75, 1.95):
        r.box('MetalIron', -h + 0.45, y + v, -0.22, h - 0.45, y + v + 0.08, -0.08, fr)
    r.box('MetalIron', -0.18, y + 1.05, -0.26, 0.18, y + 1.45, -0.05, fr)


def runner(r, x0, z0, x1, z1, y=0.0):
    """A plain red runner with a gold border."""
    r.box('ClothGold', x0, y, z0, x1, y + 0.015, z1), r.box('ClothRed', x0 + 0.16, y, z0 + 0.16, x1 - 0.16, y + 0.03, z1 - 0.16)


def straw(r, x0, z0, x1, z1, y=0.0, n=16):
    for _ in range(n):
        a, b, t = lerp(x0, x1, r.rng.random()), lerp(z0, z1, r.rng.random()), r.rng.random() * TAU
        r.tube('PlanksStraw', [(a - 0.35 * math.cos(t), y + 0.015, b - 0.35 * math.sin(t)), (a + 0.35 * math.cos(t), y + 0.03, b + 0.35 * math.sin(t))], 0.02, 3)


def greathall():
    """The great hall: laid tables under banners, hearths, and the throne on its dais under a canopy."""
    r = Room('greathall', 'castle')
    parts(r, castle_door, castle_shut)
    dressed_walls(r, shafts={'n': (-8, 8), 'e': (-8, 8), 'w': (-8, 8), 's': (-10, -6, 6, 10)}, torches={'e': (-5, 5), 'w': (-5, 5), 's': (-4.2, 4.2), 'n': (-9.6, 9.6)})
    n = r.wall('n')
    for s in (-1, 1):
        lancet(r, n, s * 2.6, 4.3, 1.3, 1.9, ('GlowRuby', 'GlowAmber', 'GlowMoon'))
        lancet(r, n, s * 6.1, 4.3, 1.3, 1.9, ('GlowMoon', 'GlowRuby', 'GlowAmber'))
        r.light(n(s * 4.3, 5, 1.2), AMBER)
        heraldry(r, n, s * 4.35, 3.6, 7.0, 1.3, 'ClothRed', 'cross')
        knight(r, n, s * 11.4, 0)
    for s in 'ew':
        fr = r.wall(s)
        for u in (-10.4, 10.4):
            heraldry(r, fr, u, 4.0, 7.0, 1.5, 'ClothBlue', 'bars')
        weapons(r, fr, 6.5, 0, 1.7), weapons(r, fr, -6.5, 0, 1.7)
    for u in (-8, 8):
        heraldry(r, r.wall('s'), u, 3.9, 7.0, 1.6, 'ClothRed', 'cross')
    cols = {p: column(r, f'pillar-{p}', 4.2) for p in ('ne', 'nw', 'se', 'sw')}
    vault(r, cols['ne'], cols['nw'], 5, 2.6, 0.26), vault(r, cols['se'], cols['sw'], 5, 2.6, 0.26)
    vault(r, cols['ne'], cols['se'], 5, 2.5, 0.24), vault(r, cols['nw'], cols['sw'], 5, 2.5, 0.24)
    vault(r, cols['ne'], cols['sw'], 5, 2.8), vault(r, cols['nw'], cols['se'], 5, 2.8)
    for p, (x, z) in cols.items():
        sx, sz = math.copysign(1, x), math.copysign(1, z)
        vault(r, (x, z), (sx * 13, z), 5, 1.2), vault(r, (x, z), (x, sz * 13), 5, 2.0)
    for s in (-1, 1):
        fr, h = side_of(r, 'dais-e' if s > 0 else 'dais-w', 'e' if s > 0 else 'w')
        ledge(r, 'dais-e' if s > 0 else 'dais-w', 'e' if s > 0 else 'w'), ledge(r, 'dais', 'e' if s > 0 else 'w')
    ledge(r, 'dais', 's', [(-3, 3)])
    cheeks(r, 'steps')
    # The rails of the dais: a stone balustrade.
    for s in (-1, 1):
        r.box('KeepLight', min(s * 3, s * 7), 2.9, 6.8, max(s * 3, s * 7), 3.08, 7.2)
        for k in range(5):
            x = s * (3.3 + 0.85 * k)
            r.lathe('KeepLight', x, 7, [(0.13, 2), (0.08, 2.3), (0.15, 2.55), (0.09, 2.9)], 6)
        for x in (3.15, 6.85):
            r.lathe('KeepDark', s * x, 7, [(0.28, 2), (0.28, 3.15), (0, 3.45)], 4, math.pi / 4)
    # The throne: a gilded seat in the front of the pier, a tall back, hangings and a canopy.
    r.box('KeepDark', -1, 2, 11, 1, 2.14, 13)
    r.box('PlanksDark', -0.75, 2.14, 11.25, 0.75, 2.75, 12.4)
    r.box('ClothRed', -0.68, 2.75, 11.22, 0.68, 2.9, 12.4)
    for s in (-1, 1):
        a, b = sorted((s * 0.72, s * 0.95))
        r.box('ClothGold', a, 2.14, 11.15, b, 3.35, 12.4)
        r.rock('ClothGold', (s * 0.84, 3.45, 11.3), (0.16, 0.16, 0.2), 4, 1, 0.1)
        r.box('ClothGold', a, 3.3, 12.2, b, 5.5, 12.45)
        r.lathe('ClothGold', s * 0.84, 12.32, [(0.12, 5.5), (0.17, 5.65), (0, 6.0)], 6)
        r.hexa('ClothRed', [(s * 0.98, 2.1, 12.45), (s * 0.98, 2.1, 13), (s * 1.02, 2.1, 13), (s * 1.02, 2.1, 12.45), (s * 0.98, 7, 11.3), (s * 0.98, 7, 13), (s * 1.02, 7, 13), (s * 1.02, 7, 11.3)])
    r.box('ClothRed', -0.72, 2.9, 12.3, 0.72, 5.3, 12.4)
    r.taper('ClothGold', -0.72, 0.72, 5.3, 6.1, 12.3, 12.42, 0.05)
    r.box('ClothBlue', -1, 2, 12.45, 1, 7, 13)
    r.box('KeepDark', -1.2, 7, 10.9, 1.2, r.top, 13)
    r.box('ClothGold', -1.24, 6.95, 10.86, 1.24, 7.1, 13)
    for k in range(8):
        x = -1.2 + 0.3 * k
        r.poly('ClothRed', [(x, 6.95, 10.88), (x + 0.3, 6.95, 10.88), (x + 0.15, 6.55, 10.88)]), r.poly('ClothRed', [(x + 0.3, 6.95, 10.89), (x, 6.95, 10.89), (x + 0.15, 6.55, 10.89)])
    r.light((0, 5.8, 10.4), AMBER)
    runner(r, -1.5, -12.6, 1.5, 2.9), runner(r, -1.5, 7.1, 1.5, 10.9, 2)
    plank_table(r, 'table-e'), plank_table(r, 'table-w')
    candles(r, 0, 4.7, -1, 1.7, r.top, 12), candles(r, 0, 5.4, 9, 1.0, r.top, 8)
    candles(r, 7, 4.9, -9, 0.8, r.top, 6), candles(r, -7, 4.9, -9, 0.8, r.top, 6)
    return r


def cells():
    """The cell block: barred cells above and below, about two galleries that face each other over the yard."""
    r = Room('cells', 'castle')
    parts(r, castle_door, castle_shut)
    dressed_walls(r, shafts={'n': (-6, 6), 's': (-6, 6)}, torches={'n': (-4.2, 4.2), 's': (-4.2, 4.2), 'e': (-5, 5), 'w': (-5, 5)})
    for sx in (-1, 1):
        q = 'e' if sx > 0 else 'w'
        face = 'w' if sx > 0 else 'e'
        fr, h = side_of(r, f'gallery-{q}', face)
        ledge(r, f'gallery-{q}', face, [(4, 8)] if sx > 0 else [(-8, -4)], cells='bars')
        cheeks(r, f'stair-{q}')
        for sz in (-1, 1):
            bid = f'cell-{"n" if sz > 0 else "s"}{q}'
            # Its front on the yard, two storeys of bars, and its front on the gallery.
            f, h = side_of(r, bid, face)
            r.box('KeepLight', -h, 3.0, -0.3, h, 3.2, 0.14, f)
            cell_front(r, f, h, 0, 3.4), cell_front(r, f, h, 3.4, r.top)
            g, h = side_of(r, bid, 's' if sz > 0 else 'n')
            cell_front(r, g, h, 2, r.top)
            x, z = r.block(bid)
            r.box('KeepShade', x - 1.9, 3.1, z - 1.9, x + 1.9, 3.25, z + 1.9)
            straw(r, x - 1.4, z - 1.4, x + 1.4, z + 1.4), straw(r, x - 1.4, z - 1.4, x + 1.4, z + 1.4, 3.25)
            bones(r, (x + sx * 0.9, 0.02, z), -sx * math.pi / 2, 0.1)
            if sx == sz:
                bones(r, (x + sx * 0.6, 3.27, z + sz * 0.5), -sx * math.pi / 2, -0.1)
            r.box('GlowMoon', x + sx * 1.97 - 0.02, 1.7, z - 0.15, x + sx * 1.97 + 0.02, 2.4, z + 0.15)
            r.light((x, 1.8, z), COLD), r.light((x, 5, z), COLD)
        # The gallery's iron rail.
        a, b = (r.brushes[f'rail-{q}'][k]['z'] for k in 'ab')
        r.box('MetalIron', sx * 8 - 0.05, 2.95, a, sx * 8 + 0.05, 3.05, b)
        for k in range(int((b - a) / 0.5) + 1):
            r.box('MetalIron', sx * 8 - 0.04, 2, a + 0.5 * k - 0.04, sx * 8 + 0.04, 3.0, a + 0.5 * k + 0.04)
        w = r.wall(q)
        for u in (-6.5, 6.5):
            for k in (-0.28, 0.28):
                r.box('MetalIron', u + k - 0.07, 4.0, 0, u + k + 0.07, 4.14, 0.07, w)
                r.chain(w(u + k, 4.05, 0.1), w(u + k * 1.3, 3.4, 0.12), 0.05)
    for u in (-6, 0, 6):
        vault(r, (-8, u), (8, u), 5.6, 1.9, 0.24)
    for s in (-1, 1):
        # A beam over each gallery's edge, from cell to cell, that the arches land on.
        r.box('KeepDark', s * 8 - 0.3, 5.3, -8, s * 8 + 0.3, 5.65, 8), r.box('KeepLight', s * 8 - 0.36, 5.65, -8, s * 8 + 0.36, 5.8, 8)
    candles(r, 0, 4.6, 0, 1.2, r.top, 8)
    gibbet(r, 4.6, 3.6, -5.4, r.top), gibbet(r, -4.6, 3.6, 5.4, r.top), gibbet(r, 1.4, 4.0, 8.4, r.top, False), gibbet(r, -1.2, 3.8, -8.6, r.top)
    r.lathe('KeepShade', 0, 0, [(1.1, 0.012), (1.1, 0.014)], 12)
    for k in range(-3, 4):
        w = math.sqrt(1.12 ** 2 - (k * 0.3) ** 2)
        r.box('MetalIron', -w, 0, k * 0.3 - 0.04, w, 0.04, k * 0.3 + 0.04)
    return r


def torture():
    """The torture room: a sunken floor under two ledges, the irons' hearth, a rack, a wheel, an iron maiden and cages."""
    r = Room('torture', 'castle')
    parts(r, castle_door, castle_shut)
    dressed_walls(r, shafts={'n': (-6, 6), 'e': (-6, 6), 's': (-6, 6), 'w': (-8,)}, torches={'n': (-4.4, 4.4), 'e': (-4.4, 4.4), 's': (-4.4, 4.4), 'w': (-4,)})
    ledge(r, 'ledge-n', 's', [(-4, 0), (6, 10)], 'bars'), ledge(r, 'ledge-e', 'w', [(-2, 2)], 'bones')
    cheeks(r, 'stair-n'), cheeks(r, 'stair-e')
    px, pz = pier(r, 'pier', 4.4)
    for a in ((px, 10), (10, pz), (px, -10), (-10, pz)):
        vault(r, (px, pz), a, 5, 2.2, 0.26)
    vault(r, (px, pz), (-10, -10), 5, 2.6, 0.22), vault(r, (px, pz), (-10, 10), 5, 1.8, 0.18), vault(r, (px, pz), (10, -10), 5, 1.8, 0.18), vault(r, (px, pz), (10, 10), 5, 1.2, 0.18)
    # The hearth where the irons heat: its hood runs up as a chimney.
    x, z = r.block('hearth')
    r.box('KeepDark', x - 1, 0, z - 1, x + 1, 0.8, z + 1)
    r.box('KeepLight', x - 1.05, 0.8, z - 1.05, x + 1.05, 0.95, z + 1.05)
    r.box('KeepShade', x - 1, 0.95, z - 0.95, x - 0.6, 2.4, z + 0.95)
    for a, b in ((0.85, 0.85), (0.85, -0.85)):
        r.box('KeepLight', x + a - 0.15, 0.95, z + b - 0.15, x + a + 0.15, 2.4, z + b + 0.15)
    r.lathe('KeepDark', x, z, [(1.55, 2.35), (1.55, 2.6), (0.8, 5.0), (0.75, r.top)], 4, math.pi / 4)
    for k in range(14):
        r.rock('GlowVein' if k % 3 else 'BoneDark', (x + r.rng.uniform(-0.5, 0.8), 1.0, z + r.rng.uniform(-0.7, 0.7)), (0.16, 0.1, 0.16), k, 1, 0.3)
    for a, h in ((-0.4, 0.7), (0, 0.95), (0.4, 0.6)):
        r.lathe('Fire', x + 0.1, z + a, [(0.15, 1.0), (0.19, 1.15), (0.1, 1.0 + h * 0.6), (0, 1.0 + h)], 5)
    for k in range(3):
        r.tube('MetalIron', [(x + 0.2, 1.1, z - 0.5 + 0.4 * k), (x + 1.35, 1.45, z - 0.62 + 0.45 * k)], 0.03, 4)
    r.light((x + 1.3, 1.6, z), EMBER)
    # The rack.
    q = r.brushes['rack']
    u0, u1, m = q['a']['x'], q['b']['x'], q['a']['z']
    r.box('PlanksDark', u0 - 0.1, 0.7, m - 0.4, u1 + 0.1, 0.84, m + 0.4)
    r.box('PlanksDark', u0 - 0.03, 0.02, m - 0.145, u1 + 0.03, 0.7, m + 0.145), r.box('PlanksDark', u0 - 0.03, 0.84, m - 0.145, u1 + 0.03, 1.03, m + 0.145)
    for u in (u0 + 0.05, u1 - 0.05):
        for s in (-1, 1):
            r.box('PlanksDark', u - 0.09, 0, m + s * 0.33 - 0.07, u + 0.09, 1.25, m + s * 0.33 + 0.07)
        r.tube('PlanksDark', [(u, 1.12, m - 0.42), (u, 1.12, m + 0.42)], 0.1, 6)
        for s in (-1, 1):
            r.chain((u, 1.12, m + s * 0.2), (lerp(u, (u0 + u1) / 2, 0.4), 1.06, m + s * 0.2), 0.05)
    # The wheel on the south wall, the iron maiden and the tools.
    s = r.wall('s')
    for q in (0.95, 0.2):
        r.tube('PlanksDark', [s(-8.0 + q * math.cos(TAU * k / 14), 1.8 + q * math.sin(TAU * k / 14), 0.25) for k in range(15)], 0.08, 5)
    for k in range(4):
        a = math.pi * k / 4
        r.tube('PlanksDark', [s(-8.0 + 0.95 * math.cos(a), 1.8 + 0.95 * math.sin(a), 0.25), s(-8.0 - 0.95 * math.cos(a), 1.8 - 0.95 * math.sin(a), 0.25)], 0.05, 4)
    w = r.wall('w')
    r.taper('MetalIron', -6.55, -5.45, 0, 1.9, 0, 0.42, 0.85, w), r.taper('MetalIron', -6.46, -5.54, 1.9, 2.5, 0, 0.36, 0.4, w)
    r.box('KeepShade', -6.02, 0.1, 0.38, -5.98, 1.9, 0.43, w)
    for h in (0.4, 1.1, 1.75):
        r.box('MetalBlade', -6.5, h, 0.3, -5.5, h + 0.07, 0.42, w)
    e = r.wall('e')
    r.box('PlanksDark', -8.8, 4.0, 0, -7.0, 4.12, 0.1, e)
    for k in range(6):
        u = -8.6 + 0.29 * k
        r.tube('MetalIron' if k % 2 else 'MetalBlade', [e(u, 4.02, 0.12), e(u, 3.4 - 0.1 * (k % 3), 0.12), e(u + 0.09, 3.25 - 0.1 * (k % 3), 0.14)], 0.03, 4)
    gibbet(r, -2, 3.7, -6.5, r.top), gibbet(r, -6.8, 3.9, 0.6, r.top), gibbet(r, 2.2, 5.4, 8, r.top, False)
    for x, z in ((-0.5, -2), (-3.6, -3.4), (3, -7.4)):
        r.chain((x, r.top, z), (x, 3.6, z), 0.06)
        r.tube('MetalIron', [(x, 3.6, z), (x + 0.02, 3.48, z), (x + 0.16, 3.4, z), (x + 0.2, 3.54, z)], [0.04, 0.04, 0.035, 0], 4)
    r.lathe('KeepShade', -2, -2, [(1.1, 0.012), (1.1, 0.014)], 12)
    for k in range(-3, 4):
        v = math.sqrt(1.12 ** 2 - (k * 0.3) ** 2)
        r.box('MetalIron', -2 - v, 0, -2 + k * 0.3 - 0.04, -2 + v, 0.04, -2 + k * 0.3 + 0.04)
    straw(r, -5, -9.6, -3, -9, n=14)
    return r


def chapel():
    """The castle's chapel: a nave of pews under a ribbed vault, coloured glass, and the altar on its steps under a great window."""
    r = Room('chapel', 'castle')
    parts(r, castle_door, castle_shut)
    dressed_walls(r, shafts={'e': (-10, 6), 'w': (-10, 6), 's': (-7,  7), 'n': (-7, 7)}, torches={'e': (-4.6, 4.6), 'w': (-4.6, 4.6), 's': (-4.2, 4.2)})
    glass = [('GlowRuby', 'GlowAmber', 'GlowMoon'), ('GlowMoon', 'GlowRuby', 'GlowAmber'), ('GlowAmber', 'GlowMoon', 'GlowRuby')]
    for s in 'ew':
        for k, u in enumerate((-11.6, -7.9, -5.2, 3.9, 8.2, 11)):
            lancet(r, r.wall(s), u, 4.1, 1.1, 2.1, glass[k % 3])
        r.light(r.wall(s)(-7.8, 5, 1.2), '#ff8a70'), r.light(r.wall(s)(8.5, 5, 1.2), COLD)
    n = r.wall('n')
    for s in (-1, 1):
        lancet(r, n, s * 5.2, 3.9, 1.3, 2.2, glass[1]), lancet(r, n, s * 3.2, 3.9, 1.1, 2.0, glass[0])
        knight(r, n, s * 8.4, 2), heraldry(r, r.wall('s'), s * 5.6, 4.0, 7.0, 1.3, 'ClothRed', 'cross')
        r.light(n(s * 4.2, 5, 1.0), AMBER)
    cols = {p: column(r, f'column-{p}', 4.2) for p in ('ne', 'nw', 'se', 'sw')}
    for a, b in (('ne', 'nw'), ('se', 'sw')):
        vault(r, cols[a], cols[b], 5, 2.6, 0.26)
    for a, b in (('ne', 'se'), ('nw', 'sw')):
        vault(r, cols[a], cols[b], 5, 2.2, 0.22)
    vault(r, cols['ne'], cols['sw'], 5, 2.8), vault(r, cols['nw'], cols['se'], 5, 2.8)
    for p, (x, z) in cols.items():
        sx, sz = math.copysign(1, x), math.copysign(1, z)
        vault(r, (x, z), (sx * 10, z), 5, 0.9), vault(r, (x, z), (x, sz * 13), 5, 2.0), vault(r, (x, z), (-sx * 7, sz * 13), 5, 2.4, 0.15)
    ledge(r, 'choir', 's', [(-4, 4)], 'bones')
    cheeks(r, 'steps')
    # The altar in the front of its pier, a gilt screen behind it, and a rose window over all.
    r.box('KeepDark', -2, 2, 11.2, 2, 2.2, 13)
    r.box('KeepLight', -1.7, 2.2, 11.35, 1.7, 3.0, 12.4), r.box('KeepDark', -1.85, 3.0, 11.2, 1.85, 3.14, 12.5)
    r.box('ClothRed', -0.7, 2.3, 11.17, 0.7, 3.17, 12.5), r.box('ClothGold', -0.06, 2.4, 11.14, 0.06, 2.95, 11.18), r.box('ClothGold', -0.3, 2.72, 11.14, 0.3, 2.82, 11.18)
    for s in (-1, 1):
        for x in (0.75, 1.35):
            r.lathe('ClothGold', s * x, 11.8, [(0.12, 3.14), (0.03, 3.2), (0.03, 3.6), (0.1, 3.65)], 6)
            r.lathe('Bone', s * x, 11.8, [(0.045, 3.65), (0.04, 3.95)], 5), r.lathe('Fire', s * x, 11.8, [(0.03, 3.95), (0.05, 4.02), (0, 4.2)], 4)
    r.box('ClothGold', -0.05, 3.14, 11.95, 0.05, 4.4, 12.05), r.box('ClothGold', -0.32, 3.9, 11.95, 0.32, 4.0, 12.05)
    r.box('KeepLight', -2, 2, 12.5, 2, r.top, 13)
    fr = lambda u, y, d: (u, y, 12.5 - d)
    for k in range(5):
        u = -1.6 + 0.8 * k
        r.arch(('ClothGold',), fr, 'pointed', 0.62, 3.95, 0.07, 0, 0.1, 6, u), r.box('KeepDark', u - 0.3, 3.2, 0, u + 0.3, 3.95, 0.03, fr)
    rose = lambda q, a, d: fr(q * math.cos(a), 6.2 + q * math.sin(a), d)
    for k in range(12):
        a, b = TAU * k / 12, TAU * (k + 1) / 12
        r.poly(('GlowRuby', 'GlowAmber', 'GlowMoon')[k % 3], [rose(0.45, a, 0.03), rose(1.25, a, 0.03), rose(1.25, b, 0.03), rose(0.45, b, 0.03)])
        r.poly('GlowAmber', [rose(0, 0, 0.03), rose(0.45, a, 0.03), rose(0.45, b, 0.03)])
        r.tube('KeepLight', [rose(0.4, a, 0.06), rose(1.3, a, 0.06)], 0.05, 4)
        r.hexa('KeepLight' if k % 2 else 'KeepDark', [rose(q, c, d) for d in (0, 0.2) for q, c in ((1.22, a), (1.5, a), (1.5, b), (1.22, b))])
    r.light((0, 6.2, 11.2), AMBER), r.light((0, 4, 10.9), WARM)
    # The pews: a Rail's length of bench, back and carved ends.
    for bid, b in r.brushes.items():
        if not bid.startswith('pew'):
            continue
        u0, u1 = sorted((b['a']['x'], b['b']['x']))
        z = b['a']['z']
        r.box('PlanksDark', u0 - 0.03, 0.02, z - 0.145, u1 + 0.03, 1.06, z + 0.145), r.box('PlanksDark', u0, 1.02, z - 0.18, u1, 1.12, z + 0.18)
        r.box('PlanksDark', u0, 0.44, z - 0.4, u1, 0.52, z - 0.08), r.box('PlanksDark', u0, 0.1, z - 0.36, u1, 0.44, z - 0.3)
        for u in (u0, u1, (u0 + u1) / 2):
            r.box('PlanksDark', u - 0.06, 0, z - 0.42, u + 0.06, 0.8, z + 0.17), r.box('PlanksDark', u - 0.06, 0.8, z - 0.15, u + 0.06, 1.3, z + 0.17)
            r.lathe('PlanksDark', u, z, [(0.1, 1.28), (0.13, 1.4), (0, 1.55)], 6)
    runner(r, -1.2, -12.6, 1.2, 2.9), runner(r, -1.2, 7.1, 1.2, 11.1, 2)
    candles(r, 0, 4.8, -3, 1.4, r.top, 10), candles(r, 0, 5.4, 9, 0.9, r.top, 6)
    return r


def loculi(r, fr, h, seed, top):
    """A wall of the dead, `2h` wide: shelves cut in it, bones and skulls on them, to `top`."""
    r.box('DungeonBlock', -h, 0, -0.9, h, top, -0.42, fr)
    r.box('KeepDark', -h, 0, -0.42, h, 0.3, 0.1, fr), r.box('KeepLight', -h, 3.3, -0.42, h, 3.55, 0.12, fr)
    r.box('DungeonBlock', -h, 3.55, -0.42, h, top, 0, fr)
    n = max(1, round(2 * h / 2))
    for k in range(n + 1):
        u = lerp(-h, h, k / n)
        a, b = max(-h, u - 0.2), min(h, u + 0.2)
        r.box('KeepLight', a, 0.3, -0.42, b, 3.3, 0.06, fr)
    for k in range(n):
        m, w = lerp(-h, h, (k + 0.5) / n), h / n - 0.2
        for j, y in enumerate((0.3, 1.3, 2.3)):
            r.box('KeepDark', m - w, y, -0.42, m + w, y + 0.12, 0.04, fr)
            r.box('KeepShade', m - w, y + 0.12, -0.42, m + w, y + 1.0, -0.4, fr)
            t = (seed + k * 3 + j) % 4
            if t < 2:
                # A body laid out, wrapped, its skull bare.
                r.tube('BoneOld', [fr(m - w * 0.75, y + 0.24, -0.18), fr(m, y + 0.3, -0.18), fr(m + w * 0.5, y + 0.28, -0.18)], [0.07, 0.17, 0.14], 5)
                r.rock('Bone', fr(m + w * 0.76, y + 0.28, -0.16), (0.14, 0.15, 0.14), seed + j, 1, 0.1)
            elif t == 2:
                for i in range(4):
                    r.rock('Bone', fr(m - w * 0.72 + w * 0.48 * i, y + 0.27, -0.12), (0.14, 0.15, 0.14), seed + i, 1, 0.12)
                for i in range(3):
                    r.rock('Bone', fr(m - w * 0.48 + w * 0.48 * i, y + 0.52, -0.15), (0.14, 0.15, 0.14), seed + i + 4, 1, 0.12)
            else:
                r.lathe('Bone', m, -0.15, [(0.05, y + 0.12), (0.045, y + 0.34)], 5, fr=fr), r.lathe('Fire', m, -0.15, [(0.03, y + 0.35), (0.05, y + 0.42), (0, y + 0.58)], 4, fr=fr)
                if j == 1:
                    r.light(fr(m, y + 0.5, 0.35), WARM)


def catacombs():
    """The catacombs: narrow lanes between walls of the dead, coffins in two corners and, up a stair in the other two, the older crypts."""
    r = Room('catacombs', 'castle')
    parts(r, castle_door, castle_shut)
    dressed_walls(r, torches={'n': (-3.7, 3.7), 's': (-3.7, 3.7), 'e': (3.7,), 'w': (-3.7,)})
    for c, sx, sz in (('ne', 1, 1), ('sw', -1, -1), ('nw', -1, 1), ('se', 1, -1)):
        for i, kind in enumerate(('long', 'short')):
            for j, side in enumerate(SIDES):
                fr, h = side_of(r, f'{kind}-{c}', side)
                x, _, z = fr(0, 0, 0.2)
                if abs(x) >= 12 or abs(z) >= 12:
                    continue
                if h > 1.1:
                    loculi(r, fr, h, i * 7 + j * 3 + len(r.lights), r.top)
                else:
                    r.box('DungeonBlock', -h, 0, -0.5, h, r.top, 0, fr), r.box('KeepDark', -h, 0, 0, h, 0.35, 0.1, fr), r.box('KeepLight', -h, 3.3, 0, h, 3.55, 0.12, fr)
                    r.box('KeepLight', -0.35, 1.4, 0, 0.35, 1.5, 0.3, fr), r.rock('Bone', fr(0, 1.68, 0.15), (0.17, 0.19, 0.18), j, 1, 0.1)
        if f'crypt-{c}' in r.brushes:
            ledge(r, f'crypt-{c}', 's' if sz > 0 else 'n', [(-3, 3)]), ledge(r, f'landing-{c}', 's' if sz > 0 else 'n', cells='bones')
            r.light((sx * 9, 4.4, sz * 10.4), CYAN)
            w = r.wall('n' if sz > 0 else 's')
            knight(r, w, sx * 9.0, 2), heraldry(r, w, sx * 7.2, 4.2, 7, 1.0, 'ClothBlue', 'cross')
        else:
            sarcophagus(r, f'tomb-{c}')
            r.light((sx * 9, 2.6, sz * 10), WARM)
            candles(r, sx * 9, 4.2, sz * 9, 0.7, r.top, 6)
            lancet(r, r.wall('n' if sz > 0 else 's'), sx * 9, 3.9, 1.1, 1.8, ('GlowMoon', 'GlowMoon', 'GlowMoon'))
    # Round arches over the lanes that leave the crossing, and a groined vault over it.
    for s in (-1, 1):
        vault(r, (-4, s * 5), (4, s * 5), 4.6, 2.4, 0.3), vault(r, (s * 5, -4), (s * 5, 4), 4.6, 2.4, 0.3)
        vault(r, (-4 * s, -4), (4 * s, 4), 4.6, 3.0, 0.24)
        for t in (-1, 1):
            r.lathe('KeepDark', s * 4.5, t * 4.5, [(0.5, 4.0), (0.95, 4.6), (0.95, 4.85)], 8)
    candles(r, 0, 4.9, 0, 1.1, r.top, 8)
    r.box('KeepDark', -1.3, 0, -1.3, 1.3, 0.03, 1.3), r.box('KeepLight', -1.1, 0, -1.1, 1.1, 0.045, 1.1)
    r.lathe('KeepDark', 0, 0, [(0.8, 0.05), (0.8, 0.055)], 8)
    return r


def armoury():
    """The armoury: a forge as wide as a gate, the loft round and behind it, racks of arms along every wall."""
    r = Room('armoury', 'castle')
    parts(r, castle_door, castle_shut)
    dressed_walls(r, shafts={'n': (-8, 8), 'e': (-8, 6), 'w': (-8, 6), 's': (-9, 9)}, torches={'n': (-6, 6), 'e': (-4.4, 8.6), 'w': (-4.4, 8.6), 's': (-4, 4)})
    x0, z0, x1, z1 = (r.brushes['forge']['rect'][k] for k in ('x0', 'z0', 'x1', 'z1'))
    f = lambda u, y, d: (u, y, z0 - d)
    # The forge: two hearths under one hood, coals, bellows, the quench.
    r.box('KeepDark', x0, 0, z0, x1, 0.85, z1), r.box('KeepLight', x0 - 0.05, 0.85, z0 - 0.08, x1 + 0.05, 1.0, z1)
    r.box('KeepShade', x0 + 0.2, 1.0, z0 + 2.4, x1 - 0.2, 3.1, z1)
    for x in (x0 + 0.3, 0, x1 - 0.3):
        r.box('KeepLight', x - 0.3, 1.0, z0, x + 0.3, 2.3, z0 + 0.6), r.box('KeepDark', x - 0.3, 1.0, z0 + 0.6, x + 0.3, 3.1, z1)
    for m in (-1.95, 1.95):
        r.arch(('KeepLight', 'KeepDark'), f, 'round', 3.1, 1.75, 0.35, -0.6, 0.12, 10, m, 'KeepWall', 4.0, 1.95)
        for k in range(26):
            r.rock('GlowVein' if k % 4 else 'BoneDark', (m + r.rng.uniform(-1.3, 1.3), 1.05, z0 + r.rng.uniform(0.3, 2.2)), (0.2, 0.13, 0.2), k, 1, 0.3)
        for k in range(6):
            h = r.rng.uniform(0.5, 1.1)
            r.lathe('Fire', m - 1.0 + 0.4 * k, z0 + 1.0 + 0.5 * (k % 2), [(0.17, 1.05), (0.22, 1.2), (0.11, 1.05 + h * 0.6), (0, 1.05 + h)], 5)
        r.light((m, 1.7, z0 - 1.0), EMBER)
    r.hexa('KeepWall', [(x0, 4.0, z0), (x1, 4.0, z0), (x1, 4.0, z1), (x0, 4.0, z1), (x0 + 1.3, r.top, z0 + 1.3), (x1 - 1.3, r.top, z0 + 1.3), (x1 - 1.3, r.top, z1), (x0 + 1.3, r.top, z1)])
    r.box('KeepLight', x0 - 0.1, 3.85, z0 - 0.2, x1 + 0.1, 4.1, z1 + 0.05)
    for s in 'ew':
        g, h = side_of(r, 'forge', s)
        r.box('KeepWall', -h, 2, -0.3, h, 4.0, 0, g)
        weapons(r, g, 0, 2, 2.6, 1.3)
    g, h = side_of(r, 'forge', 'n')
    r.box('KeepWall', -h, 1, -0.3, h, 4.0, 0, g)
    for u in (-2.4, 0, 2.4):
        r.box('KeepLight', u - 0.25, 2, 0, u + 0.25, 3.9, 0.12, g)
    r.box('ClothGold', -0.5, 4.4, 0.32, 0.5, 5.4, 0.5, lambda u, y, d: (u, y, z0 + d))
    # The lofts and their stairs.
    ledge(r, 'loft-e', 's', [(-4, 0)], 'bars'), ledge(r, 'loft-w', 's', [(0, 4)], 'bars')
    cheeks(r, 'stair-e'), cheeks(r, 'stair-w')
    for p in ('e', 'w'):
        x, z = pier(r, f'pier-{p}', 4.4)
        sx = math.copysign(1, x)
        vault(r, (x, z), (sx * 12, z), 5, 1.8, 0.24), vault(r, (x, z), (x, -12), 5, 1.4, 0.24), vault(r, (x, z), (sx * 4, 6), 5, 2.4, 0.26)
        vault(r, (x, z), (sx * 12, 6), 5, 2.4, 0.18)
        w = r.wall(p)
        weapons(r, w, -10.1, 0, 2.6, 1.3), weapons(r, w, -6.1, 0, 2.2, 1.3), weapons(r, w, 9.6, 2, 2.6, 1.3)
        heraldry(r, r.wall('n'), sx * 10, 4.4, 7.1, 1.3, 'ClothRed', 'bars'), weapons(r, r.wall('n'), sx * 3.2, 2, 2.8, 1.3)
        weapons(r, r.wall('s'), sx * 6.6, 0, 3.0, 1.3), knight(r, r.wall('s'), sx * 10.8, 0)
    vault(r, (5, -7), (-5, -7), 5, 2.6, 0.26)
    # The anvil on its block, a sword half made across it; the bench with its helms.
    q = r.brushes['anvil']
    x, z = (q['a']['x'] + q['b']['x']) / 2, q['a']['z']
    r.box('MetalIron', x - 1.03, 0.7, z - 0.145, x + 1.03, 1.05, z + 0.145)
    r.lathe('PlanksDark', x - 0.45, z, [(0.42, 0), (0.38, 0.62)], 8), r.lathe('PlanksDark', x + 0.45, z, [(0.42, 0), (0.38, 0.62)], 8)
    r.box('PlanksDark', x - 1.03, 0.02, z - 0.145, x + 1.03, 0.7, z + 0.145)
    r.taper('MetalIron', x - 0.5, x + 0.5, 0.6, 0.85, z - 0.2, z + 0.2, 0.7), r.box('MetalIron', x - 0.75, 0.85, z - 0.2, x + 0.7, 1.12, z + 0.2)
    r.tube('MetalIron', [(x - 0.75, 1.0, z), (x - 1.15, 1.06, z)], [0.13, 0], 6)
    r.box('GlowVein', x - 0.3, 1.12, z - 0.05, x + 0.9, 1.16, z + 0.05), r.light((x, 1.5, z), EMBER)
    q = r.brushes['bench']
    x, z = (q['a']['x'] + q['b']['x']) / 2, q['a']['z']
    r.box('PlanksDark', x - 1.1, 0.92, z - 0.42, x + 1.1, 1.06, z + 0.42), r.box('PlanksDark', x - 1.03, 0.02, z - 0.145, x + 1.03, 0.92, z + 0.145)
    for s in (-1, 1):
        for t in (-1, 1):
            r.box('PlanksDark', x + s * 0.95 - 0.07, 0, z + t * 0.32 - 0.07, x + s * 0.95 + 0.07, 0.92, z + t * 0.32 + 0.07)
    for k in range(3):
        r.lathe('MetalBlade' if k % 2 else 'MetalIron', x - 0.7 + 0.7 * k, z, [(0.2, 1.06), (0.22, 1.25), (0.17, 1.42), (0, 1.54)], 8)
        r.box('KeepShade', x - 0.84 + 0.7 * k, 1.24, z - 0.225, x - 0.56 + 0.7 * k, 1.29, z - 0.15)
    # Suits of armour on their stands, each against a face of a pier.
    for p in ('e', 'w'):
        for side in 'ns':
            g, _ = side_of(r, f'pier-{p}', side)
            armour(r, g, 0, 0)
    candles(r, 0, 4.7, -2, 1.3, r.top, 8)
    for x, z in ((-2.6, 2.4), (2.6, 2.4), (0, 3.4)):
        r.chain((x, r.top, z), (x, 3.7, z), 0.07)
        r.tube('MetalIron', [(x, 3.7, z), (x + 0.02, 3.55, z), (x + 0.2, 3.45, z), (x + 0.25, 3.62, z)], [0.05, 0.05, 0.04, 0], 4)
    return r


def cellars():
    """The cellars: low barrel vaults on squat piers, great tuns along the walls and casks to fight round."""
    r = Room('cellars', 'castle')
    parts(r, castle_door, castle_shut)
    dressed_walls(r, string=3.2, torches={'n': (3.7,), 's': (-3.7,), 'e': (-3.7,), 'w': (3.7,)})
    cs = {p: pier(r, f'pier-{p}', 2.7, stone='KeepWall') for p in ('ne', 'nw', 'se', 'sw')}
    # Barrel vaults from pier to pier and to the walls: broad low arches with the wall over them.
    for s in (-1, 1):
        for along in (0, 1):
            fr = (lambda u, y, d, s=s: (u, y, s * 5 + d - 0.55)) if along else (lambda u, y, d, s=s: (s * 5 + d - 0.55, y, u))
            r.arch(('KeepLight', 'KeepDark'), fr, 'flat', 8.0, 3.1, 0.4, 0, 1.1, 14, 0, 'KeepWall', r.top, 4, rise=2.0)
            for t in (-1, 1):
                r.arch(('KeepLight', 'KeepDark'), fr, 'flat', 4.0, 3.5, 0.35, 0.1, 1.0, 8, t * 8, 'KeepWall', r.top, 2, rise=1.3)
        vault(r, (-4.4 * s, -4.4), (4.4 * s, 4.4), 3.2, 2.3, 0.22)
    for bid in ('tuns-ne', 'tuns-sw', 'tuns-nw', 'tuns-se'):
        q = r.brushes[bid]['rect']
        x, z = r.block(bid)
        tall = q['z1'] - q['z0'] > q['x1'] - q['x0']
        out = 'x' if tall else 'z'
        for k in (-1, 1):
            c = (x, 1.12, z + k) if tall else (x + k, 1.12, z)
            cask(r, c, 1.0, 2.0, out, True)
            cask(r, (c[0], 3.1, c[2]), 0.98, 1.9, out)
        cask(r, (x, 4.85, z), 0.85, 1.8, out)
        for k in (-0.7, 0.7):
            r.box('PlanksDark', *((x + k - 0.1, 0, z - 2, x + k + 0.1, 0.3, z + 2) if tall else (x - 2, 0, z + k - 0.1, x + 2, 0.3, z + k + 0.1)))
        side = r.wall('e' if x > 0 else 'w') if tall else r.wall('n' if z > 0 else 's')
        u = z if tall else x
        r.box('KeepDark', u - 2, 0, 0, u + 2, r.top, 0.25, side)
    for bid in ('casks-ne', 'casks-sw'):
        q = r.brushes[bid]
        x, z = (q['a']['x'] + q['b']['x']) / 2, q['a']['z']
        for k in (-1, 0, 1):
            r.lathe('PlanksDark', x + 0.72 * k, z, [(0.3, 0), (0.39, 0.45), (0.39, 0.6), (0.31, 1.05)], 9)
            for y, w in ((0.15, 0.345), (0.85, 0.36)):
                r.lathe('MetalIron', x + 0.72 * k, z, [(w, y), (w + 0.01, y + 0.08)], 9)
            r.lathe('PlanksStraw', x + 0.72 * k, z, [(0.27, 1.04), (0.27, 1.06)], 9)
        r.lathe('MetalIron', x, z, [(0.05, 1.06), (0.12, 1.08), (0.12, 1.36), (0.06, 1.44)], 7), r.lathe('ClothGold', x + 0.5, z, [(0.06, 1.06), (0.09, 1.2)], 6)
    for s in 'nesw':
        fr = r.wall(s)
        # Shelves of bottles in the bare corner of each wall.
        u = {'n': 7, 's': -7, 'e': -7, 'w': 7}[s]
        for h in (0.7, 1.35, 2.0):
            r.box('PlanksDark', u - 1.3, h, 0, u + 1.3, h + 0.08, 0.32, fr)
            for k in range(7):
                v = u - 1.1 + 0.36 * k
                r.lathe('ClothBlue' if k % 3 else 'ClothRed', v, 0.17, [(0.09, h + 0.08), (0.09, h + 0.3), (0.03, h + 0.38), (0.03, h + 0.5)], 6, fr=fr)
        for v in (u - 1.3, u + 1.3):
            r.box('PlanksDark', v - 0.06, 0, 0, v + 0.06, 2.6, 0.34, fr)
    candles(r, 0, 3.9, 0, 0.95, r.top, 8)
    straw(r, -3, 6.5, 3, 7.6, n=12), straw(r, -3, -7.6, 3, -6.5, n=12)
    return r


# ========================================================================================================================= Arabian palace

def palace_door(r, fr, y):
    """A horseshoe arch in red and white, in a gilded frame, on tiled jambs."""
    r.arch(('MarbleWhite', 'PalaceRed'), fr, 'horseshoe', 2.9, y + 2.75, 0.46, 0, 0.3, 15)
    for s in (-1, 1):
        a, b = sorted((s * 1.52, s * 2.3))
        r.box('ZelligeTeal', a, y, 0, b, y + 2.4, 0.2, fr)
        r.lathe('MarbleWhite', s * 1.66, 0.24, [(0.15, y), (0.15, y + 0.16), (0.1, y + 0.24), (0.1, y + 2.2), (0.17, y + 2.45), (0.17, y + 2.6)], 8, fr=fr)
        r.lathe('GoldLeaf', s * 1.66, 0.24, [(0.12, y + 2.16), (0.19, y + 2.5), (0.19, y + 2.62)], 8, fr=fr)
        a, b = sorted((s * 2.3, s * 2.46))
        r.box('GoldLeaf', a, y, 0, b, y + 5.05, 0.26, fr)
    r.box('GoldLeaf', -2.46, y + 5.05, 0, 2.46, y + 5.22, 0.26, fr)
    r.box('ZelligeBlue', -2.3, y + 4.75, 0, 2.3, y + 5.05, 0.12, fr)


def screen(r, fr, u, y, w, h):
    """A turned lattice screen before a lamplit window."""
    r.box('GlowAmber', u - w / 2, y, 0, u + w / 2, y + h, 0.03, fr)
    n = max(3, round(w / 0.3))
    m = max(3, round(h / 0.3))
    for k in range(n + 1):
        v = u - w / 2 + w * k / n
        r.box('PlanksDark', v - 0.035, y, 0.06, v + 0.035, y + h, 0.12, fr)
    for k in range(m + 1):
        v = y + h * k / m
        r.box('PlanksDark', u - w / 2, v - 0.035, 0.06, u + w / 2, v + 0.035, 0.12, fr)
    for i in range(n):
        for j in range(m):
            if (i + j) % 2 == 0:
                a, b = u - w / 2 + w * (i + 0.5) / n, y + h * (j + 0.5) / m
                r.poly('PlanksDark', [fr(a - 0.1, b, 0.09), fr(a, b - 0.1, 0.09), fr(a + 0.1, b, 0.09), fr(a, b + 0.1, 0.09)])


def palace_shut(r, fr, y, side):
    """The same arch blind, a lattice window behind it lit from within."""
    r.arch(('MarbleWhite', 'PalaceRed'), fr, 'horseshoe', 2.3, y + 2.3, 0.4, 0, 0.26, 13)
    screen(r, fr, 0, y + 1.35, 2.1, 2.1)
    r.box('ZelligeTeal', -1.6, y, 0, 1.6, y + 1.3, 0.16, fr)
    r.box('GoldLeaf', -1.7, y + 1.24, 0, 1.7, y + 1.36, 0.24, fr)
    for s in (-1, 1):
        a, b = sorted((s * 1.72, s * 1.86))
        r.box('GoldLeaf', a, y, 0, b, y + 4.35, 0.2, fr)
    r.box('GoldLeaf', -1.86, y + 4.35, 0, 1.86, y + 4.5, 0.2, fr)
    r.light(fr(0, y + 2.4, 0.7), AMBER)


def lantern(r, x, y, z, size, top, glow='GlowAmber', colour=AMBER):
    """A pierced brass lantern on a chain: `y` its lowest point."""
    s = size
    r.lathe('GoldLeaf', x, z, [(0, y), (0.1 * s, y + 0.12 * s), (0.32 * s, y + 0.3 * s), (0.34 * s, y + 0.36 * s)], 8)
    r.lathe(glow, x, z, [(0.28 * s, y + 0.36 * s), (0.4 * s, y + 0.62 * s), (0.28 * s, y + 0.95 * s)], 8)
    r.lathe('GoldLeaf', x, z, [(0.34 * s, y + 0.95 * s), (0.36 * s, y + 1.0 * s), (0.2 * s, y + 1.25 * s), (0.05 * s, y + 1.45 * s), (0.07 * s, y + 1.52 * s), (0, y + 1.65 * s)], 8)
    for k in range(8):
        a = TAU * (k + 0.5) / 8
        c, d = math.cos(a), math.sin(a)
        r.tube('GoldLeaf', [(x + q * s * c, y + h * s, z + q * s * d) for q, h in ((0.31, 0.36), (0.43, 0.62), (0.31, 0.95))], 0.025 * s, 3)
    r.chain((x, y + 1.62 * s, z), (x, top, z), 0.04)
    if colour:
        r.light((x, y + 0.6 * s, z), colour)


def tiled_wall(r, crest):
    """The walls every palace room has: a tiled dado under a gold band, and a frieze of battlements under a cornice at `crest`."""
    for s, fr, runs in each_wall(r):
        for a, b in runs:
            us = steps(a, b, 1.0)
            for u0, u1 in zip(us, us[1:]):
                y = r.wall_floor(s, (u0 + u1) / 2)
                hi = max(r.wall_floor(s, u0 + 0.02), r.wall_floor(s, u1 - 0.02))
                r.box('ZelligeTeal', u0, y - 0.3, 0, u1, hi + 1.15, 0.07, fr)
                r.box('GoldLeaf', u0, hi + 1.15, 0, u1, hi + 1.25, 0.11, fr)
        h = r.half_of(s)
        r.box('ZelligeBlue', -h, crest, 0, h, crest + 0.5, 0.08, fr)
        r.box('GoldLeaf', -h, crest - 0.1, 0, h, crest, 0.14, fr)
        r.box('GoldLeaf', -h, crest + 0.5, 0, h, crest + 0.62, 0.2, fr)
        n = round(2 * h / 0.8)
        for k in range(n):
            u = -h + 2 * h * (k + 0.5) / n
            r.box('MarbleWhite', u - 0.26, crest + 0.62, 0, u + 0.26, crest + 0.78, 0.12, fr)
            r.box('MarbleWhite', u - 0.14, crest + 0.78, 0, u + 0.14, crest + 0.94, 0.12, fr)


def carpet(r, x0, z0, x1, z1, y=0.0, mat='CarpetRed'):
    r.box('ClothSaffron', x0, y, z0, x1, y + 0.015, z1)
    r.box('ClothPurple', x0 + 0.15, y, z0 + 0.15, x1 - 0.15, y + 0.025, z1 - 0.15)
    r.box(mat, x0 + 0.4, y, z0 + 0.4, x1 - 0.4, y + 0.035, z1 - 0.4)


def cushions(r, fr, u0, u1, y):
    """A low divan along a wall: a bolster and cushions against it."""
    r.box('ClothPurple', u0, y, 0, u1, y + 0.3, 0.44, fr)
    r.box('GoldLeaf', u0, y + 0.02, 0.4, u1, y + 0.09, 0.45, fr)
    n = max(1, round((u1 - u0) / 0.62))
    for k in range(n):
        u = lerp(u0, u1, (k + 0.5) / n)
        m = ('ClothSaffron', 'ClothTeal', 'ClothRed')[k % 3]
        r.rock(m, fr(u, y + 0.52, 0.2), (0.29, 0.27, 0.16) if fr(1, 0, 0)[0] != fr(0, 0, 0)[0] else (0.16, 0.27, 0.29), k, 1, 0.08)


def marble_cluster(r, x, z, top, shafts=True):
    """A Block as a tiled pier with a slender marble column at each corner, one gilded head over all."""
    q = math.pi / 4
    r.lathe('MarbleWhite', x, z, [(1.4, 0), (1.4, 0.22), (1.3, 0.3)], 4, q)
    r.lathe('ZelligeTeal', x, z, [(0.86, 0.3), (0.86, top - 0.6)], 4, q)
    for sx in (-1, 1):
        for sz in (-1, 1):
            a, b = x + 0.72 * sx, z + 0.72 * sz
            r.lathe('MarbleWhite', a, b, [(0.24, 0.28), (0.24, 0.42), (0.165, 0.52), (0.15, top - 0.95)], 8)
            r.lathe('GoldLeaf', a, b, [(0.17, top - 1.0), (0.18, top - 0.92), (0.15, top - 0.86), (0.27, top - 0.5)], 8)
    r.lathe('MarbleWhite', x, z, [(1.4, top - 0.52), (1.4, top - 0.3)], 4, q)
    r.lathe('GoldLeaf', x, z, [(1.4, top - 0.3), (1.4, top - 0.2)], 4, q)



def divan():
    """The divan: a domed pavilion of horseshoe arches over a great carpet, cushioned daises in two corners, lamps of coloured glass."""
    r = Room('divan', 'palace')
    top = r.top
    parts(r, palace_door, palace_shut)
    tiled_wall(r, 5.6)
    for p in ('ne', 'nw', 'se', 'sw'):
        x, z = r.block(f'column-{p}')
        marble_cluster(r, x, z, 3.5)
        r.lathe('PalaceStucco', x, z, [(1.1, 3.28), (1.1, top)], 4, math.pi / 4)
    # The pavilion's arches, and its walls up to the ceiling.
    for s in (-1, 1):
        for fr in (lambda u, y, d, s=s: (u, y, s * 6 + d - 0.4), lambda u, y, d, s=s: (s * 6 + d - 0.4, y, u)):
            r.arch(('MarbleWhite', 'PalaceRed'), fr, 'flat', 10.4, 3.5, 0.5, 0.05, 0.75, 21, fill='PalaceStucco', fill_top=top, rise=2.2)
            r.box('ZelligeBlue', -5.3, 6.3, 0.0, 5.3, 6.75, 0.8, fr)
            r.box('GoldLeaf', -5.3, 6.2, -0.05, 5.3, 6.3, 0.85, fr)
        # Outer arches, from the pavilion to the walls.
        for e in (-1, 1):
            for fr in (lambda u, y, d, s=s, e=e: (e * (9.85 + u), y, s * 6 + d - 0.3), lambda u, y, d, s=s, e=e: (s * 6 + d - 0.3, y, e * (9.85 + u))):
                r.arch(('MarbleWhite', 'PalaceRed'), fr, 'flat', 6.1, 3.6, 0.36, 0, 0.6, 15, fill='PalaceStucco', fill_top=top, rise=2.0)
    # Its dome: a shallow gilded star of ribs, and the great lamp.
    for k in range(16):
        a = TAU * k / 16
        r.tube('GoldLeaf', [(5.4 * t * math.cos(a), lerp(6.95, 6.4, t), 5.4 * t * math.sin(a)) for t in (0.12, 0.5, 1.0)], 0.07, 3)
    r.tube('GoldLeaf', [(2.7 * math.cos(TAU * k / 16), 6.7, 2.7 * math.sin(TAU * k / 16)) for k in range(17)], 0.08, 4)
    lantern(r, 0, 3.9, 0, 1.45, top)
    for k in range(6):
        a = TAU * (k + 0.5) / 6
        g, c = (('GlowRuby', None), ('GlowMoon', None), ('GlowAmber', None))[k % 3]
        lantern(r, 2.6 * math.cos(a), 4.5 + 0.35 * (k % 2), 2.6 * math.sin(a), 0.6, 6.75, g, c)
    for x, z, g, c in ((9.8, 0, 'GlowRuby', '#ff7a60'), (-9.8, 0, 'GlowMoon', COLD), (0, 9.8, 'GlowMoon', COLD), (0, -9.8, 'GlowRuby', '#ff7a60')):
        lantern(r, x, 3.7, z, 0.9, top, g, c)
    lantern(r, 10.2, 4.5, 11, 0.8, top), lantern(r, -10.2, 4.5, -11, 0.8, top)
    carpet(r, -3.9, -3.9, 3.9, 3.9)
    carpet(r, -9.6, 7.0, -3.9, 11.0, 0, 'CarpetBlue'), carpet(r, 3.9, -11.0, 9.6, -7.0, 0, 'CarpetBlue')
    carpet(r, 8.0, 9.6, 12.3, 12.3, 1), carpet(r, -12.3, -12.3, -8.0, -9.6, 1)
    cushions(r, r.wall('n'), 7.4, 12.5, 1), cushions(r, r.wall('e'), 9.4, 12.5, 1)
    cushions(r, r.wall('s'), -12.5, -7.4, 1), cushions(r, r.wall('w'), -12.5, -9.4, 1)
    cushions(r, r.wall('n'), -9.4, -4.4, 0), cushions(r, r.wall('s'), 4.4, 9.4, 0)
    for s, u in (('n', -8), ('e', -7.2), ('s', 8), ('w', 7.2), ('n', 9.8), ('s', -9.8)):
        screen(r, r.wall(s), u, 2.7 if abs(u) != 9.8 else 3.3, 2.2, 1.7)
    return r


def palm(r, fr, u, y, top):
    """A palm in a tiled pot against a wall, its crown over a Fighter's head."""
    r.lathe('ZelligeBlue', u, 0.24, [(0.15, y), (0.22, y + 0.35), (0.2, y + 0.5)], 8, fr=fr)
    r.tube('BarkPalm', [fr(u, y + 0.45, 0.22), fr(u + 0.08, y + 1.8, 0.24), fr(u - 0.03, y + 3.4, 0.36), fr(u, top, 0.6)], [0.1, 0.085, 0.075, 0.09], 6)
    c = Vector(fr(u, top, 0.6))
    for k in range(9):
        a = TAU * k / 9 + 0.2
        way = Vector((math.cos(a), 0, math.sin(a)))
        side = Vector((-way.z, 0, way.x))
        spine = [c + way * t * 1.45 + Vector((0, 0.5 * math.sin(t * 2.6) - 0.35 * t * t, 0)) for t in (0, 0.35, 0.7, 1.0)]
        for i in range(3):
            w0, w1 = (0.05, 0.26, 0.2, 0.0)[i], (0.05, 0.26, 0.2, 0.0)[i + 1]
            for e in (-1, 1):
                p, q = spine[i], spine[i + 1]
                r.poly('LeafPalm', [p, q, q + side * e * w1 - Vector((0, w1 * 0.6, 0)), p + side * e * w0 - Vector((0, w0 * 0.6, 0))][:4 if w1 else 3] if w1 else [p, q, p + side * e * w0 - Vector((0, w0 * 0.6, 0))])


def alcazar():
    """The alcazar: a hall of two-tiered red and white arches either side of a water channel, leading up to a golden sunburst."""
    r = Room('alcazar', 'palace')
    top = r.top
    parts(r, palace_door, palace_shut)
    tiled_wall(r, 6.6)
    bi = ('MarbleWhite', 'PalaceRed')
    for s, e in ((1, 'e'), (-1, 'w')):
        for k in (1, 2):
            x, z = r.block(f'column-{e}{k}')
            marble_cluster(r, x, z, 3.4)
            r.lathe('PalaceStucco', x, z, [(0.95, 3.18), (0.95, top)], 4, math.pi / 4)
        # Along the hall: a horseshoe, and a round arch over it, as at Cordoba.
        for z, w in ((-8, 2.3), (-11.95, 1.5)):
            fr = lambda u, y, d, s=s, z=z: (s * 5 + d - 0.32, y, z + u)
            r.arch(bi, fr, 'horseshoe', w, 3.45, 0.34, 0, 0.64, 13)
            r.arch(bi, fr, 'round', w + 0.4, 5.55, 0.36, 0.06, 0.58, 11, fill='PalaceStucco', fill_top=top, half=(w + 1.7) / 2)
        # Out to the side walls.
        for z in (-10, -6):
            fr = lambda u, y, d, s=s, z=z: (s * (7.85 + u), y, z + d - 0.3)
            r.arch(bi, fr, 'round', 4.3, 3.6, 0.34, 0, 0.6, 13, fill='PalaceStucco', fill_top=top)
        # Light towers at the foot of the stair: a tiled drum, a gallery and a gilded onion dome.
        x, z = r.block(f'column-{e}3')
        q = math.pi / 8
        r.lathe('MarbleWhite', x, z, [(1.38, 0), (1.38, 0.3), (1.15, 0.45)], 8, q)
        r.lathe('ZelligeTeal', x, z, [(1.05, 0.4), (0.98, 3.0)], 8, q)
        r.lathe('GoldLeaf', x, z, [(1.0, 2.95), (1.25, 3.3), (1.25, 3.42)], 8, q)
        r.lathe('GlowAmber', x, z, [(0.62, 3.4), (0.62, 4.6)], 8, q)
        for k in range(8):
            a = TAU * k / 8 + q
            r.lathe('MarbleWhite', x + 0.92 * math.cos(a), z + 0.92 * math.sin(a), [(0.12, 3.4), (0.08, 3.55), (0.08, 4.4), (0.14, 4.6)], 6)
        r.lathe('MarbleWhite', x, z, [(1.2, 4.58), (1.2, 4.8)], 8, q)
        r.lathe('GoldLeaf', x, z, [(0.85, 4.8), (1.12, 5.25), (1.0, 5.8), (0.5, 6.4), (0.1, 6.8), (0.16, 6.95), (0, 7.3)], 8, q)
        r.light((x - s * 1.4, 3.9, z - 1.2), AMBER)
        palm(r, r.wall(e), -4.0, 0, 3.7), palm(r, r.wall(e), 4.2, 0, 3.7)
        screen(r, r.wall(e), -8, 2.5, 1.9, 1.7), screen(r, r.wall(e), -11.9, 2.5, 1.2, 1.7)
        screen(r, r.wall(e), 10, 3.8, 2.2, 1.8)
        lantern(r, s * 7.9, 3.8, -8, 0.8, top)
        cushions(r, r.wall(e), 7.8, 12.4, 2)
    # Across the nave.
    for z in (-10, -6):
        fr = lambda u, y, d, z=z: (u, y, z + d - 0.4)
        r.arch(bi, fr, 'flat', 8.7, 3.5, 0.55, 0, 0.8, 19, fill='PalaceStucco', fill_top=top, rise=3.0)
    # The channel: a strip of water flush in the marble, a star basin at its head.
    r.box('MarbleGreen', -0.95, 0, -12.6, 0.95, 0.02, 1.9), r.box('GoldLeaf', -0.72, 0, -12.4, 0.72, 0.03, 1.7), r.box('WaterBasin', -0.62, 0, -12.3, 0.62, 0.04, 1.6)
    for t in (0, math.pi / 4):
        r.lathe('MarbleGreen', 0, -3, [(2.5, 0), (2.5, 0.045)], 4, t), r.lathe('GoldLeaf', 0, -3, [(2.2, 0), (2.2, 0.05)], 4, t), r.lathe('WaterBasin', 0, -3, [(2.05, 0), (2.05, 0.055)], 4, t)
    carpet(r, -1.6, 7.2, 1.6, 12.6, 2)
    carpet(r, -9.0, 8.0, -3.0, 12.2, 2, 'CarpetBlue'), carpet(r, 3.0, 8.0, 9.0, 12.2, 2, 'CarpetBlue')
    # The sunburst over the throne's end, and the throne's gilded screens.
    n = r.wall('n')
    for k in range(17):
        a = math.pi * k / 16
        l = 1.5 if k % 2 else 2.0
        c, d = math.cos(a), math.sin(a)
        w = 0.13
        r.hexa('GoldLeaf', [n(*p) for p in ((c * 3.0 - d * w, 5.4 + d * 1.9 + c * w, 0), (c * 3.0 + d * w, 5.4 + d * 1.9 - c * w, 0), (c * 3.0 + d * w, 5.4 + d * 1.9 - c * w, 0.16), (c * 3.0 - d * w, 5.4 + d * 1.9 + c * w, 0.16),
                                            (c * (3.0 + l) - d * 0.03, min(top, 5.4 + d * (1.9 + l * 0.35)), 0), (c * (3.0 + l) + d * 0.03, min(top, 5.4 + d * (1.9 + l * 0.35)), 0), (c * (3.0 + l) + d * 0.03, min(top, 5.4 + d * (1.9 + l * 0.35)), 0.1), (c * (3.0 + l) - d * 0.03, min(top, 5.4 + d * (1.9 + l * 0.35)), 0.1))])
    for s in (-1, 1):
        r.arch(bi, n, 'horseshoe', 2.0, 4.1, 0.36, 0, 0.26, 13, u=s * 6.2)
        screen(r, n, s * 6.2, 3.3, 1.9, 1.7)
        cushions(r, n, *sorted((s * 4.4, s * 8.2)), 2)
        lantern(r, s * 6, 5.4, 10, 1.0, top)
        r.light(n(s * 3.3, 4.6, 0.8), AMBER)
    lantern(r, 0, 4.3, -8, 1.1, top), lantern(r, 0, 4.4, -1.5, 1.3, top)
    # The stair's cheeks.
    for s in (-1, 1):
        face = lambda u, y, d: (u, y, 7 - d)
        a, b = sorted((s * 4.0, s * 10))
        r.box('ZelligeBlue', a, 0, 0, b, 1.75, 0.08, face), r.box('MarbleWhite', a, 1.75, 0, b, 2.0, 0.16, face), r.box('GoldLeaf', a, 1.68, 0, b, 1.76, 0.14, face)
    return r


# =========================================================================================================================== magical cave

def cave_depth(r, side, u, y):
    """How far the rock stands out of a cave's wall: shallow where a Fighter passes, leaning in overhead."""
    seed = 1 + SIDES.index(side) + len(r.name)
    # Off the highest floor about it, so rock leaning over a low floor does not reach over a ledge beside it.
    h = y - max(r.wall_floor(side, u + e, 0.4) for e in (-0.8, 0, 0.8))
    n = lumps(u, y, seed)
    low = 0.05 + 0.37 * n
    over = smooth((h - 3.4) / 2.6)
    return low + over * (0.5 + 1.3 * n)


def cave_walls(r, mats, crystals, lights):
    main, deep = mats
    top = r.top
    for s, fr, runs in each_wall(r):
        for a, b in runs:
            us = steps(a, b, 0.75)
            r.sheet(lambda u, y, s=s: deep if lumps(u, y, 40 + SIDES.index(s), 1.3) > 0.62 else main, fr, us, steps(0, top, 0.7), lambda u, y, s=s: cave_depth(r, s, u, y))

    # A doorway's own rock runs to the runs' ends, so no seam shows whichever way it is shifted.
    def around(fr, y0, side, hole):
        us = steps(-BAY - 1.0, BAY + 1.0, 0.7)
        # A row begins at the doorway's own floor, so no rock stands over its sill.
        ys = [*steps(0, y0, 0.7)[:-1], *steps(y0, top, 0.7)] if y0 else steps(0, top, 0.7)

        def depth(u, y):
            d = cave_depth(r, side, u, y)
            if hole and abs(u) < 1.75:
                # Drawn back over the opening: only its arch hangs into it.
                return d if y > y0 + 4 else 0.02
            # The skin's own edges sink into the runs either side.
            return d * smooth((BAY + 1.05 - abs(u)) / 0.8)

        r.sheet(main, fr, us, ys, depth, (lambda u, y: abs(u) < 1.78 and y0 - 0.05 < y < y0 + 4.05 or (y < y0 - 0.35)) if hole else (lambda u, y: y < y0 - 0.35))

    def door(r, fr, y):
        side = r.node[-1]
        around(fr, y, side, True)
        for k in range(11):
            a = math.pi * k / 10
            u, h = 1.98 * math.cos(a), y + (3.2 + 0.95 * math.sin(a))
            size = 0.42 + 0.1 * math.sin(k * 2.4)
            r.rock(deep if k % 2 else main, fr(u, h, 0.1), (size, size, 0.32) if side in 'ns' else (0.32, size, size), k, 1)
        for s in (-1, 1):
            for k in range(5):
                size = (0.34, 0.4, 0.3)
                r.rock(main if k % 2 else deep, fr(s * 1.95, y + 0.3 + 0.68 * k, 0.1), size if side in 'ns' else size[::-1], k + 20 * s, 1)
            crystals(r, fr, s * 2.35, y, 3, 0.8, side)
            crystals(r, fr, s * 1.7, y + 3.9, 2, 0.5, side)
        r.light(fr(0, y + 3.5, 0.9), lights[0])

    def shut(r, fr, y, side):
        around(fr, y, side, False)
        # A split geode in the rock.
        n = 14
        rim = [(0, 0)] * n
        for k in range(n):
            a = TAU * k / n
            w = 1.45 + 0.2 * math.sin(k * 2.1)
            rim[k] = (w * math.cos(a), y + 2.1 + w * 1.05 * math.sin(a))
            size = (0.3, 0.34, 0.24)
            r.rock(deep, fr(rim[k][0], rim[k][1], 0.2), size if side in 'ns' else size[::-1], k, 1)
        r.poly('GlowPink' if lights[1] == PINK else 'CrystalViolet', [fr(a, b, 0.42) for a, b in rim])
        for k in range(16):
            a, q = r.rng.random() * TAU, 0.35 + 0.8 * r.rng.random()
            p = fr(q * 1.1 * math.cos(a), y + 2.1 + q * 1.1 * math.sin(a), 0.34)
            i = fr(0, y + 2.1, 0.7)
            way = Vector(i) - Vector(p)
            r.crystal('CrystalPale' if k % 3 == 0 else 'CrystalCyan', p, way, 0.3 if Vector(p).y < y + 3 else 0.5, 0.1, 5)
        r.light(fr(0, y + 2.2, 0.9), lights[1])

    parts(r, door, shut)
    # The roof: a hanging skin of rock.
    roof = lambda u, y, d: (u, top - d, y)
    r.sheet(lambda u, y: deep if lumps(u, y, 77, 1.6) > 0.6 else main, roof, steps(-r.hw, r.hw, 1.15), steps(-r.hd, r.hd, 1.15), lambda u, y: 0.05 + 1.0 * lumps(u, y, 90, 3.2))


def cluster(r, fr, u, y, n, size, side):
    """Small crystals growing out of a wall's foot or over a doorway."""
    for k in range(n):
        a = (k - (n - 1) / 2) * 0.5
        p = Vector(fr(u + a * 0.35, y + 0.02, 0.2))
        q = Vector(fr(u + a * 1.0, y + 1.0, 0.24 if y < 3 else 0.5))
        if y >= 3.5:
            q = Vector(fr(u + a, y - 0.8, 0.45))
        r.crystal(('CrystalCyan', 'CrystalViolet', 'CrystalPale')[k % 3], p, q - p, size * (0.7 + 0.5 * r.rng.random()), 0.07 + 0.05 * size)


def spikes(r, mats, n, long, keep):
    """Stalactites, all well over a Fighter's head."""
    for _ in range(n):
        x, z = r.rng.uniform(-r.hw + 1, r.hw - 1), r.rng.uniform(-r.hd + 1, r.hd - 1)
        room = r.top - 0.4 - (r.floor(x, z) + keep)
        l = min(room, long * (0.4 + r.rng.random()))
        w = 0.12 + 0.13 * l
        r.lathe(mats[r.rng.random() < 0.4], x, z, [(0, r.top - 0.45 - l), (w * 0.45, r.top - 0.45 - l * 0.55), (w, r.top - 0.4), (w * 1.5, r.top)], 5, r.rng.random() * TAU)


def ledge_rocks(r, a, b, top, mats, seed):
    """Boulders bedded in a ledge's side from `a` to `b` (its solid on the left of the way from a to b)."""
    a, b = Vector((a[0], 0, a[1])), Vector((b[0], 0, b[1]))
    n = max(2, round((b - a).length / 0.75))
    for k in range(n):
        p = a.lerp(b, (k + 0.5) / n)
        for h in range(2):
            s = 0.36 + 0.08 * math.sin(seed + k * 2.7 + h)
            r.rock(mats[(k + h) % 2], (p.x, top * (0.24 + 0.42 * h), p.z), (s + 0.1, top * 0.27, s), seed + k * 2 + h, 1)


def great_crystal(r, bid, colours, height, glow):
    x, z = r.block(bid)
    for k in range(9):
        a = TAU * k / 9
        r.rock('GeodeDeep' if k % 2 else 'GeodeRock', (x + 0.85 * math.cos(a), 0.18, z + 0.85 * math.sin(a)), (0.45, 0.5, 0.45), k, 1)
    lean = r.rng.random() * TAU
    r.crystal(colours[0], (x, 0, z), (0.12 * math.cos(lean), 1, 0.12 * math.sin(lean)), height, 0.62)
    for k in range(7):
        a = TAU * k / 7 + lean
        t = 0.1 + 0.09 * (k % 3)
        l = height * (0.62 - 0.12 * (k % 4))
        # A long one leans less: it stays over its Block until it is overhead.
        r.crystal(colours[k % len(colours)], (x + 0.5 * math.cos(a), 0, z + 0.5 * math.sin(a)), (t * math.cos(a), 1, t * math.sin(a)), l, 0.2 + 0.09 * (k % 3))
    for h, s in ((1.4, 1), (3.4, -1)):
        r.light((x + 1.3 * s * math.cos(lean), h, z + 1.3 * s * math.sin(lean)), glow)


def geode():
    """The geode: a violet cavern grown through with giant crystals, a rock shelf along its far side."""
    r = Room('geode', 'cave')
    rock = ('GeodeRock', 'GeodeDeep')
    cave_walls(r, rock, cluster, (CYAN, VIOLET))
    great_crystal(r, 'crystal-sw', ('CrystalCyan', 'CrystalPale', 'CrystalCyan'), 6.2, CYAN)
    great_crystal(r, 'crystal-se', ('CrystalViolet', 'CrystalCyan', 'CrystalViolet'), 5.6, VIOLET)
    great_crystal(r, 'crystal-e', ('CrystalPale', 'CrystalViolet', 'CrystalCyan'), 6.6, '#a0b8ff')
    for a, b in (((-13, 4), (-8, 6)), ((-8, 6), (-5, 9)), ((-5, 9), (5, 9))):
        ledge_rocks(r, a, b, 2, rock, int(a[0] * 3))
    # Clusters along the walls' foot, and hanging from the roof.
    for s, us in (('s', (-10.5, -5.2, 8.6, 11.6)), ('e', (-11, -6, 4.4, 7.6)), ('w', (-10, -5, 6.4, 10.5)), ('n', (-10.5, -6.4, 7, 11.2))):
        fr = r.wall(s)
        for k, u in enumerate(us):
            y = r.wall_floor(s, u)
            cluster(r, fr, u, y, 4, 0.95, s)
            if k % 2 == 0:
                r.light(fr(u, y + 0.9, 0.7), (CYAN, VIOLET)[(k // 2) % 2])
    for x, z, m in ((0, -4, 'CrystalCyan'), (-3, 3.5, 'CrystalViolet'), (4.5, 1, 'CrystalPale'), (-9.5, -1.5, 'CrystalViolet'), (9.5, -5, 'CrystalCyan')):
        for k in range(6):
            a = TAU * k / 6
            r.crystal(m, (x + 0.25 * math.cos(a), r.top - 0.2, z + 0.25 * math.sin(a)), (0.45 * math.cos(a), -1, 0.45 * math.sin(a)), 1.1 + 0.75 * (k % 3), 0.13 + 0.05 * (k % 2))
        r.light((x, r.top - 2.2, z), CYAN if m == 'CrystalCyan' else VIOLET)
    spikes(r, rock, 46, 1.9, 3.9)
    # Veins of light through the floor.
    for k in range(9):
        a = TAU * k / 9 + 0.3
        p = [(1.0, 0), (2.3, 0.18), (3.6, -0.1), (4.7, 0.14)]
        line = [(q * math.cos(a + t), -3 + q * math.sin(a + t)) for q, t in p]
        for (x0, z0), (x1, z1), w in zip(line, line[1:], (0.09, 0.06, 0.04)):
            d = Vector((x1 - x0, z1 - z0)).normalized() * w
            if all(r.floor(x, z) == 0 for x, z in ((x0, z0), (x1, z1))):
                r.poly('CrystalCyan', [(x0 - d.y, 0.02, z0 + d.x), (x0 + d.y, 0.02, z0 - d.x), (x1 + d.y, 0.02, z1 - d.x), (x1 - d.y, 0.02, z1 + d.x)])
    return r


def giant_shroom(r, bid, cap, glow, colour, h, w):
    """A mushroom as big as a tree: a bulging stem on roots, a skirt, a spotted cap with glowing gills."""
    x, z = r.block(bid)
    lx, lz = 0.25 * math.cos(h * 7), 0.25 * math.sin(h * 7)
    r.lathe('ShroomStem', x, z, [(1.0, 0), (0.78, 0.35), (0.62, 1.1), (0.55, 2.2), (0.5, h - 0.6), (0.62, h)], 10)
    for k in range(7):
        a = TAU * k / 7 + h
        r.tube('ShroomStem', [(x + 0.45 * math.cos(a), 0.75, z + 0.45 * math.sin(a)), (x + 0.95 * math.cos(a), 0.22, z + 0.95 * math.sin(a)), (x + 1.3 * math.cos(a + 0.2), 0.0, z + 1.3 * math.sin(a + 0.2))], [0.2, 0.16, 0.05], 5)
    r.lathe(cap, x, z, [(0.6, h - 0.55), (0.98, h - 0.75), (0.62, h - 0.42)], 10, caps=False)
    r.lathe(glow, x + lx * 0.3, z + lz * 0.3, [(0.55, h - 0.1), (w * 0.93, h + 0.12)], 14, caps=False)
    for k in range(14):
        a = TAU * k / 14
        r.poly('ShroomStem', [(x + 0.6 * math.cos(a), h - 0.12, z + 0.6 * math.sin(a)), (x + w * 0.9 * math.cos(a), h + 0.08, z + w * 0.9 * math.sin(a)), (x + 0.6 * math.cos(a), h - 0.34, z + 0.6 * math.sin(a))])
    prof = [(w * 0.95, h + 0.06), (w, h + 0.22), (w * 0.86, h + 0.62), (w * 0.55, h + 1.0), (w * 0.2, h + 1.18), (0, h + 1.2)]
    r.lathe(cap, x, z, prof, 14, caps=False)
    for k in range(11):
        a, q = TAU * k / 11 * 2.4, 0.3 + 0.55 * ((k * 0.37) % 1)
        yy = h + 1.2 - 0.95 * q ** 2.2
        r.lathe(glow, x + w * q * math.cos(a), z + w * q * math.sin(a), [(0.2, yy - 0.1), (0.17, yy + 0.05), (0, yy + 0.1)], 6)
    r.light((x + 1.5 * math.cos(h), h - 0.5, z + 1.5 * math.sin(h)), colour)


def shelf_fungus(r, fr, u, y, n, mat, glow):
    """Bracket fungus climbing a wall."""
    for k in range(n):
        a, h, w = u + 0.32 * math.sin(k * 2.3), y + 0.42 * k, 0.42 - 0.035 * k
        pts = [(a + w * math.cos(math.pi * j / 6), 0.05 + w * math.sin(math.pi * j / 6)) for j in range(7)]
        r.poly(mat, [fr(p, h + 0.1, d) for p, d in pts])
        r.poly(glow, [fr(p, h - 0.02, d) for p, d in pts])
        for p, q in zip(pts, pts[1:]):
            r.poly(mat, [fr(p[0], h - 0.02, p[1]), fr(q[0], h - 0.02, q[1]), fr(q[0], h + 0.1, q[1]), fr(p[0], h + 0.1, p[1])])


def sprouts(r, fr, u, y, n, size, side):
    """Little glowing mushrooms by a doorway or a wall's foot; over it, hanging roots."""
    for k in range(n):
        if y >= 3.5:
            r.tube('BarkPalm', [fr(u + 0.3 * k - 0.3, y + 0.7, 0.3), fr(u + 0.34 * k - 0.4, y + 0.1, 0.42), fr(u + 0.3 * k - 0.32, y - 0.5, 0.36)], [0.07, 0.05, 0.0], 4)
            continue
        a, h = u + (k - (n - 1) / 2) * 0.3, y + size * (0.35 + 0.3 * ((k * 0.61) % 1))
        r.lathe('ShroomStem', a, 0.2, [(0.05, y), (0.035, h)], 5, fr=fr)
        r.lathe('GlowSpore' if k % 2 else 'GlowPink', a, 0.2, [(0.16, h - 0.03), (0.13, h + 0.07), (0, h + 0.14)], 7, fr=fr)


def grotto():
    """The grotto: a mossy cave under glowing mushrooms as big as trees, roots hanging through its roof."""
    r = Room('grotto', 'cave')
    rock = ('GeodeMoss', 'GeodeDeep')
    cave_walls(r, rock, sprouts, (SPORE, PINK))
    giant_shroom(r, 'cap-nw', 'ShroomCap', 'GlowPink', PINK, 4.4, 2.7)
    giant_shroom(r, 'cap-ne', 'ShroomTeal', 'GlowSpore', SPORE, 5.6, 2.0)
    giant_shroom(r, 'cap-se', 'ShroomCap', 'GlowPink', PINK, 5.0, 2.5)
    giant_shroom(r, 'cap-sw', 'ShroomTeal', 'GlowSpore', SPORE, 5.7, 2.2)
    ledge_rocks(r, (-8, -8), (-12, -8), 2, rock, 3), ledge_rocks(r, (8, 8), (8, 12), 2, rock, 9)
    for s, us in (('n', (-10.4, -6, 6.2, 10)), ('e', (-10.6, -6.4, 5.6, 10)), ('s', (-10, -5.6, 5, 9.8)), ('w', (-10, -6.2, 5.4, 9.6))):
        fr = r.wall(s)
        for k, u in enumerate(us):
            y = r.wall_floor(s, u)
            if k % 2:
                sprouts(r, fr, u, y, 6, 1.1, s)
                r.light(fr(u, y + 0.8, 0.7), (SPORE, PINK)[(k // 2) % 2])
            else:
                shelf_fungus(r, fr, u, y + 0.6, 5, 'ShroomTeal' if s in 'ns' else 'ShroomCap', 'GlowSpore' if s in 'ns' else 'GlowPink')
    # Roots through the roof, with a glowing bud here and there.
    for k in range(34):
        x, z = r.rng.uniform(-11, 11), r.rng.uniform(-11, 11)
        low = r.floor(x, z) + 3.5 + r.rng.random() * 1.6
        pts = [(x + 0.25 * math.sin(j * 1.9 + k), lerp(r.top, low, j / 4), z + 0.25 * math.cos(j * 1.6 + k)) for j in range(5)]
        r.tube('BarkPalm', pts, [0.13, 0.09, 0.06, 0.045, 0.02], 4)
        if k % 3 == 0:
            r.lathe('GlowSpore', pts[-1][0], pts[-1][2], [(0, low - 0.16), (0.09, low - 0.04), (0, low + 0.12)], 5)
    spikes(r, rock, 18, 1.2, 4.2)
    # A ring of mushrooms, flat moss and spores in the floor's middle: a fairy ring.
    for k in range(20):
        a = TAU * k / 20
        q = 3.1 + 0.2 * math.sin(k * 2.2)
        r.lathe('GlowSpore' if k % 2 else 'GlowPink', q * math.cos(a), q * math.sin(a), [(0.13, 0.0), (0.09, 0.05)], 6)
    r.light((0, 1.2, 0), SPORE)
    return r


# ============================================================================================================================ pits of hell

def hell_door(r, fr, y):
    """Two great tusks meeting over a doorway, on a mound of skulls."""
    for s in (-1, 1):
        r.tube('Bone', [fr(s * 1.95, y - 0.1, 0.12), fr(s * 2.1, y + 1.2, 0.16), fr(s * 1.95, y + 2.6, 0.22), fr(s * 1.35, y + 3.75, 0.34), fr(s * 0.35, y + 4.45, 0.5)], [0.36, 0.34, 0.28, 0.2, 0], 7)
        r.tube('BoneOld', [fr(s * 2.45, y + 2.7, 0.08), fr(s * 2.85, y + 3.7, 0.3), fr(s * 2.7, y + 4.7, 0.8)], [0.22, 0.15, 0], 6)
        for k, (u, h) in enumerate(((2.3, 0.16), (2.65, 0.14), (2.45, 0.42), (2.15, 0.62))):
            skull(r, fr, s * u, y + h, 0.17, 0.2, k)
        for h in (0.9, 1.9, 2.8):
            r.lathe('MetalIron', s * 2.03, 0.15, [(0.4, y + h), (0.4, y + h + 0.09)], 7, squash=(1, 0.7), fr=fr)
    skull(r, fr, 0, y + 4.75, 0.25, 0.42, 3, True)
    r.light(fr(0, y + 3.4, 0.9), EMBER)


def skull(r, fr, u, y, d, s, k=0, lit=False):
    """A skull looking out of a wall."""
    n = 7
    rings = ((0.55, -0.75, 0.12), (0.62, -0.35, 0.3), (0.95, 0.05, 0.36), (1.0, 0.45, 0.3), (0.7, 0.9, 0.1), (0, 1.05, 0))
    r.lathe('Bone' if k % 3 else 'BoneOld', u, d, [(q * s, y + h * s) for q, h, _ in rings], n, turn=math.pi / 2, squash=(0.86, 1), fr=fr)
    for e in (-1, 1):
        r.box('GlowEye' if lit else 'BoneDark', u + e * 0.34 * s - 0.17 * s, y - 0.02 * s, d + 0.78 * s, u + e * 0.34 * s + 0.17 * s, y + 0.3 * s, d + 0.93 * s, fr)
    r.box('BoneDark', u - 0.09 * s, y - 0.32 * s, d + 0.76 * s, u + 0.09 * s, y - 0.1 * s, d + 0.92 * s, fr)


def hell_shut(r, fr, y, side):
    """A demon's face in the rock, fire in its eyes and throat."""
    r.taper('BrimstoneRock', -1.9, 1.9, y, y + 0.7, 0, 0.42, 0.8, fr)
    # Brow, cheeks and jaw, about a burning mouth.
    r.poly('Lava', [fr(-0.95, y + 0.75, 0.06), fr(0.95, y + 0.75, 0.06), fr(1.05, y + 1.6, 0.06), fr(-1.05, y + 1.6, 0.06)])
    for s in (-1, 1):
        r.hexa('BrimstoneDark', [fr(*p) for p in ((s * 0.0, y + 2.3, 0), (s * 1.5, y + 2.75, 0), (s * 1.5, y + 2.75, 0.32), (s * 0.0, y + 2.3, 0.44), (s * 0.0, y + 2.85, 0), (s * 1.7, y + 3.3, 0), (s * 1.6, y + 3.2, 0.25), (s * 0.0, y + 2.8, 0.4))])
        r.hexa('BrimstoneRock', [fr(*p) for p in ((s * 0.9, y + 0.6, 0), (s * 1.6, y + 0.9, 0), (s * 1.5, y + 0.9, 0.3), (s * 0.95, y + 0.65, 0.4), (s * 0.85, y + 1.9, 0), (s * 1.75, y + 2.3, 0), (s * 1.6, y + 2.2, 0.28), (s * 0.75, y + 1.9, 0.42))])
        r.poly('GlowEye', [fr(s * 0.28, y + 2.02, 0.2), fr(s * 1.2, y + 2.25, 0.2), fr(s * 1.15, y + 2.6, 0.2), fr(s * 0.35, y + 2.36, 0.2)])
        r.tube('BoneOld', [fr(s * 1.45, y + 3.0, 0.1), fr(s * 2.2, y + 3.5, 0.2), fr(s * 2.55, y + 4.4, 0.5), fr(s * 2.2, y + 5.3, 1.0)], [0.34, 0.28, 0.17, 0], 7)
        for k in range(4):
            u = s * (0.14 + 0.25 * k)
            r.lathe('Bone', u, 0.24, [(0, y + 1.6 - 0.34 - 0.12 * (k == 3)), (0.1, y + 1.62)], 5, fr=fr)
            r.lathe('Bone', u, 0.24, [(0.1, y + 0.7), (0, y + 0.98 + 0.2 * (k == 2))], 5, fr=fr)
    r.taper('BrimstoneRock', -0.3, 0.3, y + 1.6, y + 2.4, 0, 0.45, 0.5, fr)
    r.light(fr(0, y + 1.5, 0.8), EMBER)


def vein(r, fr, u, y, h, seed):
    """A crack in the rock with fire behind it."""
    rng = random.Random(seed)
    pts = [(u, y)]
    while pts[-1][1] < y + h:
        pts.append((pts[-1][0] + rng.uniform(-0.45, 0.45), pts[-1][1] + rng.uniform(0.35, 0.8)))
    n = len(pts)
    w = [0.02 + 0.13 * math.sin(math.pi * k / (n - 1)) for k in range(n)]
    for k in range(n - 1):
        (a, b), (c, d) = pts[k], pts[k + 1]
        r.poly('GlowVein', [fr(a - w[k], b, 0.09), fr(a + w[k], b, 0.09), fr(c + w[k + 1], d, 0.09), fr(c - w[k + 1], d, 0.09)])
        for s in (-1, 1):
            r.hexa('BrimstoneDark', [fr(*p) for p in ((a + s * w[k], b, 0), (a + s * (w[k] + 0.22), b, 0), (a + s * (w[k] + 0.12), b, 0.16), (a + s * w[k], b, 0.18), (c + s * w[k + 1], d, 0), (c + s * (w[k + 1] + 0.22), d, 0), (c + s * (w[k + 1] + 0.12), d, 0.16), (c + s * w[k + 1], d, 0.18))])


def rim(r, bid, seed):
    """A lava pool's lip: broken black plates flush in the floor, bright cracks running from them."""
    q = r.brushes[bid]['rect']
    x0, z0, x1, z1 = q['x0'], q['z0'], q['x1'], q['z1']
    rng = random.Random(seed)
    for (ax, az), (bx, bz) in (((x0, z0), (x1, z0)), ((x1, z0), (x1, z1)), ((x1, z1), (x0, z1)), ((x0, z1), (x0, z0))):
        ox, oz = (0 if ax != bx else (1 if ax == x1 else -1)), (0 if az != bz else (1 if az == z1 else -1))
        n = 7
        for k in range(n):
            a, b = (k + 0.04) / n, (k + 0.96) / n
            w0, w1 = rng.uniform(0.3, 0.75), rng.uniform(0.3, 0.75)
            p, s = (lerp(ax, bx, a), lerp(az, bz, a)), (lerp(ax, bx, b), lerp(az, bz, b))
            h = 0.03
            r.hexa('ObsidianSpire', [(p[0], -0.2, p[1]), (s[0], -0.2, s[1]), (s[0] + ox * w1, -0.2, s[1] + oz * w1), (p[0] + ox * w0, -0.2, p[1] + oz * w0), (p[0], h, p[1]), (s[0], h, s[1]), (s[0] + ox * w1, h - 0.01, s[1] + oz * w1), (p[0] + ox * w0, h - 0.01, p[1] + oz * w0)])


def hell_walls(r):
    """Scorched rock leaning in overhead, split by burning cracks."""
    for s, fr, runs in each_wall(r):
        i = SIDES.index(s)
        for a, b in runs:
            us = steps(a, b, 1.0)
            for u0, u1 in zip(us, us[1:]):
                u, y = (u0 + u1) / 2, r.wall_floor(s, (u0 + u1) / 2)
                h = 0.5 + 1.3 * lumps(u, i * 9, 3, 1.1)
                r.taper('BrimstoneDark', u0 - 0.1, u1 + 0.1, y - 0.2, y + h, 0, 0.2 + 0.2 * lumps(u, i, 5, 1.0), 0.35, fr)
                q = 1.0 + 2.0 * lumps(u, i * 5, 8, 1.4)
                w = 0.7 + 0.9 * lumps(u, i * 3, 2, 1.7)
                foot = max(r.top - q, y + 3.4)
                r.hexa('BrimstoneRock', [fr(*p) for p in ((u - 0.12, foot, 0), (u + 0.12, foot, 0), (u + 0.1, foot, 0.12), (u - 0.1, foot, 0.12), (u0 - 0.15, r.top, 0), (u1 + 0.15, r.top, 0), (u1, r.top, w), (u0, r.top, w))])


def maw():
    """The maw: the inside of a dead titan. Its ribs are the walls, its spine the roof, and its skull drools fire."""
    r = Room('maw', 'hell')
    top = r.top
    parts(r, hell_door, hell_shut)
    hell_walls(r)
    # The skull: a face cut from a grid stood out of the Block's front (z = 9), its mouth open on the lava pool before it.
    W, D = 5.0, 9.0
    mouth = lambda x, y: abs(x) < 2.75 - 0.25 * (y - 1.0) ** 2 and y < 2.45
    socket = lambda x, y: ((abs(x) - 1.75) / 1.05) ** 2 + ((y - 4.0 - 0.22 * (abs(x) - 1.75)) / 0.72) ** 2
    nose = lambda x, y: (abs(x) / (0.62 - 0.35 * (y - 2.75))) + abs(y - 3.05) / 0.62

    def front(x, y):
        q = max(0.0, 1 - (x / 5.4) ** 4)
        d = 0.42 * q
        if y > 3.2:
            d += 0.55 * smooth((y - 3.2) / 1.0) * q
        # Brow, cheekbones and teeth ridge.
        d += 0.5 * math.exp(-((y - 4.95) / 0.35) ** 2) * q
        s = socket(x, y)
        if s < 1:
            d -= 1.5 * (1 - s) ** 0.5
        if nose(x, y) < 1:
            d -= 0.9
        if y < 3.2:
            d = min(d, 0.43)
        return d

    face = lambda u, y, d: (u, y, D - d)
    xs, ys = steps(-W, W, 0.36), steps(0, top, 0.33)
    r.sheet(lambda x, y: 'BoneDark' if socket(x, y) < 0.8 or nose(x, y) < 0.95 else ('BoneOld' if lumps(x, y, 12, 0.9) > 0.6 else 'Bone'), face, xs, ys, front, mouth)
    for s in (-1, 1):
        r.poly('Bone', [(s * W, 0, 9), (s * W, 0, 13), (s * W, top, 13), (s * W, top, 9)])
        r.rock('GlowEye', (s * 1.78, 4.0, 10.0), (0.36, 0.33, 0.3), 1, 2, 0.05)
        r.light((s * 1.78, 4.0, 8.6), BLOOD)
        # Horns, curling out over the room.
        r.tube('BoneOld', [(s * 4.2, 4.9, 9.3), (s * 6.0, 5.3, 8.2), (s * 7.2, 5.2, 6.2), (s * 7.0, 4.6, 4.2), (s * 6.1, 4.2, 3.2)], [0.75, 0.62, 0.45, 0.25, 0], 8)
        for k in range(4):
            r.tube('BoneDark', [(s * (4.75 + 0.55 * k) + 0.7 * math.cos(TAU * j / 8) * 0.35, 5.08 + 0.05 * k + (0.7 - 0.05 * k) * math.sin(TAU * j / 8), 9.0 - 0.38 * k + 0.7 * math.cos(TAU * j / 8)) for j in range(9)], 0.05, 3)
    # Inside the mouth: dark, a tongue of lava running out into the pool.
    r.box('BoneDark', -3.1, 0.0, 9.6, 3.1, 0.02, 12.6), r.box('BoneDark', -3.1, 0, 12.4, 3.1, 3, 12.6), r.box('BoneDark', -3.1, 2.6, 9.4, 3.1, 2.7, 12.6)
    for s in (-1, 1):
        r.poly('BoneDark', [(s * 3.0, 0, 9.4), (s * 3.0, 0, 12.6), (s * 3.0, 2.7, 12.6), (s * 3.0, 2.7, 9.4)])
    r.poly('Lava', [(-1.9, 0.5, 12.3), (1.9, 0.5, 12.3), (1.7, 0.22, 9.05), (-1.7, 0.22, 9.05)])
    r.poly('Lava', [(-1.7, 0.22, 9.05), (1.7, 0.22, 9.05), (1.9, -4, 8.7), (-1.9, -4, 8.7)])
    r.light((0, 1.2, 8.4), EMBER)
    for k in range(9):
        x = (k - 4) * 0.58
        long = 0.95 if k in (1, 7) else 0.55
        r.lathe('Bone', x, 8.78, [(0, 2.5 - long), (0.2, 2.35), (0.24, 2.65)], 6)
        if abs(x) > 1.8:
            r.lathe('Bone', x, 8.78, [(0.22, 0.0), (0, 0.85 + 0.2 * (k % 2))], 6)
    # Two tusks broken off and standing in the floor.
    for bid, s in (('fang-e', 1), ('fang-w', -1)):
        x, z = r.block(bid)
        for k in range(8):
            a = TAU * k / 8
            r.rock('BrimstoneDark', (x + 0.95 * math.cos(a), 0.15, z + 0.95 * math.sin(a)), (0.42, 0.45, 0.42), k, 1)
        r.tube('Bone', [(x, 0, z), (x + s * 0.1, 1.4, z), (x + s * 0.05, 2.9, z - 0.15), (x - s * 0.45, 4.3, z - 0.5), (x - s * 1.2, 5.5, z - 1.0)], [0.92, 0.82, 0.62, 0.38, 0], 9)
        for h in (0.8, 1.9):
            r.lathe('MetalIron', x + s * 0.08, z, [(0.92 - 0.05 * h, h), (0.92 - 0.05 * h, h + 0.14)], 9)
        r.chain((x + s * 0.7, 1.95, z - 0.55), (x + s * 0.72, 0.4, z - 0.72), 0.08)
    # The ribs, up the side walls and over to the spine.
    for z in (-11.4, -8.8, -6.2, -3.6, 4.0, 6.4):
        for s in (-1, 1):
            t = 0.33 + 0.03 * math.sin(z)
            r.tube('Bone' if round(z * 10) % 4 else 'BoneOld', [(s * 12.88, -0.1, z), (s * 12.84, 1.8, z), (s * 12.8, 3.2, z), (s * 12.1, 4.5, z), (s * 9.6, 5.45, z - 0.1), (s * 5.4, 5.75, z - 0.25), (s * 0.35, 5.72, z - 0.4)], [t * 1.1, t, t, t * 1.05, t, t * 0.85, t * 0.6], 7)
    for k in range(12):
        z = -12.4 + 1.85 * k
        r.rock('BoneOld', (0, 5.72, z), (0.62, 0.42, 0.6), k, 1, 0.12)
        r.lathe('Bone', 0, z, [(0, 4.75), (0.2, 5.4)], 5)
        r.tube('Bone', [(-1.2, 5.65, z + 0.1), (0, 5.5, z), (1.2, 5.65, z + 0.1)], [0, 0.22, 0], 5)
    for k, bid in enumerate(('drool', 'pool-se', 'pool-sw')):
        rim(r, bid, k)
        x, z = r.block(bid)
        r.light((x, 0.6, z), EMBER)
    for s in 'ew':
        fr = r.wall(s)
        for k, u in enumerate((-10.1, -7.5, -4.9, 5.2, 9.6)):
            vein(r, fr, u, 0.6, 3.2, k + 10 * (s == 'e'))
        r.light(fr(-7.5, 2.0, 0.8), EMBER), r.light(fr(5.2, 2.0, 0.8), EMBER)
    fr = r.wall('s')
    for k, u in enumerate((-9, -5, 5, 9)):
        vein(r, fr, u, 0.5, 3.4, k + 40)
        for j in range(5):
            skull(r, fr, u + 1.2 + 0.42 * (j % 3) - 0.4, 0.2 + 0.34 * (j // 3), 0.16, 0.21, j + k)
    r.light(fr(-6, 1.6, 0.8), EMBER), r.light(fr(6, 1.6, 0.8), EMBER)
    return r


def spire(r, bid):
    """A Block as a claw of black glass, burning at its heart, skulls caught on it, chained to the roof."""
    x, z = r.block(bid)
    for k in range(9):
        a = TAU * k / 9
        r.rock('BrimstoneDark', (x + 0.95 * math.cos(a), 0.2, z + 0.95 * math.sin(a)), (0.42, 0.55, 0.42), k, 1)
    r.lathe('GlowVein', x, z, [(0.6, 0.0), (0.5, 2.4), (0.25, 5.2)], 6)
    for k in range(6):
        a = TAU * k / 6 + 0.26
        c, s = math.cos(a), math.sin(a)
        h = 4.2 + 1.0 * (k % 3) + 0.35 * (k % 2)
        r.tube('ObsidianSpire', [(x + 0.7 * c, 0, z + 0.7 * s), (x + 0.78 * c, 1.6, z + 0.78 * s), (x + 0.6 * c, 3.1, z + 0.6 * s), (x + (0.55 + 0.35 * (k % 2)) * c, h, z + (0.55 + 0.35 * (k % 2)) * s), (x + 1.1 * c * (k % 2) + 0.2 * c, h + 1.3, z + 1.1 * s * (k % 2) + 0.2 * s)], [0.42, 0.36, 0.28, 0.17, 0], 5)
        if k % 2:
            fr = lambda u, y, d, c=c, s=s: (x + (0.95 + d) * c - u * s, y, z + (0.95 + d) * s + u * c)
            skull(r, fr, 0, 1.35 + 0.8 * (k % 3), 0.0, 0.25, k, k == 3)
        r.chain((x + 0.6 * c, 3.3, z + 0.6 * s), (x + 2.6 * c, r.top, z + 2.6 * s), 0.07) if k % 3 == 0 else None
    d = Vector((-x, 0, -z)).normalized()
    r.light((x + 1.4 * d.x, 1.6, z + 1.4 * d.z), EMBER), r.light((x - 1.2 * d.z, 4.2, z + 1.2 * d.x), BLOOD)


def lavafall(r, side, u, w):
    """Lava pouring down a wall from a gargoyle's mouth, and away through the floor."""
    fr = r.wall(side)
    y = 4.6
    skull(r, fr, u, y + 0.35, 0.35, 0.85, 1, True)
    for s in (-1, 1):
        r.tube('BoneOld', [fr(u + s * 0.6, y + 0.9, 0.4), fr(u + s * 1.4, y + 1.4, 0.7), fr(u + s * 1.6, y + 2.3, 1.2)], [0.24, 0.17, 0], 6)
    us = steps(u - w, u + w, 0.35)
    r.sheet('Lava', fr, us, steps(0, y, 0.65), lambda a, h: 0.12 + 0.24 * (1 - ((a - u) / w) ** 2) * (0.75 + 0.25 * math.sin(a * 6 + h)))
    for s in (-1, 1):
        for k in range(6):
            size = (0.3, 0.45, 0.24)
            r.rock('BrimstoneDark', fr(u + s * (w + 0.12), 0.3 + 0.78 * k, 0.1), size if side in 'ns' else size[::-1], k, 1)
    r.light(fr(u, 1.6, 1.0), EMBER), r.light(fr(u, 4.2, 1.6), EMBER)


def brimstone():
    """Brimstone: two crags over burning pits, fire falling down the walls, the damned hung in cages from the roof."""
    r = Room('brimstone', 'hell')
    top = r.top
    parts(r, hell_door, hell_shut)
    hell_walls(r)
    spire(r, 'spire-ne'), spire(r, 'spire-sw')
    for k, bid in enumerate(('pool-ne', 'pool-sw')):
        rim(r, bid, k + 7)
        x, z = r.block(bid)
        r.light((x, 0.6, z), EMBER)
    lavafall(r, 'n', 9, 1.1), lavafall(r, 'e', 9, 1.1), lavafall(r, 's', -9, 1.1), lavafall(r, 'w', -9, 1.1)
    # The crags' faces: broken rock and skulls.
    rock = ('BrimstoneRock', 'BrimstoneDark')
    ledge_rocks(r, (-13, 7), (-7, 7), 2, rock, 4), ledge_rocks(r, (7, -7), (13, -7), 2, rock, 8), ledge_rocks(r, (-7, 7), (-7, 9), 2, rock, 5), ledge_rocks(r, (7, -9), (7, -7), 2, rock, 6)
    for s in (-1, 1):
        face = lambda u, y, d, s=s: (s * u, y, s * (-7 + d) if s > 0 else 7 - d)
        for k in range(9):
            skull(r, face, 7.7 + 0.62 * k * (1 if s > 0 else 1), 0.95 + 0.45 * math.sin(k * 2.2), 0.2, 0.2, k, k == 4)
    # The walls: cracks, and stakes driven in with skulls on them.
    for s, us in (('n', (-10.8, -5.2, 5.4)), ('e', (-10.6, -5.4, 5.2)), ('s', (-5.2, 5.4, 10.8)), ('w', (-5.2, 5.4, 10.6))):
        fr = r.wall(s)
        for k, u in enumerate(us):
            y = r.wall_floor(s, u)
            vein(r, fr, u, y + 0.5, 3.2, k * 5 + SIDES.index(s))
            for e in (-1, 1):
                r.tube('PlanksDark', [fr(u + e * 0.8, y, 0.2), fr(u + e * 0.85, y + 1.9 + 0.3 * k, 0.24)], [0.06, 0.05], 5)
                skull(r, fr, u + e * 0.85, y + 2.0 + 0.3 * k, 0.2, 0.2, k + e)
        r.light(fr(us[1], r.wall_floor(s, us[1]) + 2, 0.8), EMBER)
    # The damned in their cages, on long chains; hooks and chains between.
    for x, z, y in ((0, 0, 4.9), (9, 2.5, 4.0), (-9, -2.5, 4.0), (-2.5, 8.6, 4.4), (2.8, -8.4, 4.4), (9.4, 9.2, 3.8), (-9.2, -9.4, 3.8)):
        gibbet(r, x, y, z, top)
    for k in range(18):
        x, z = r.rng.uniform(-11.5, 11.5), r.rng.uniform(-11.5, 11.5)
        low = max(r.floor(x, z) + 3.5, top - 0.8 - 2.6 * r.rng.random())
        r.chain((x, top, z), (x, low, z), 0.06)
        r.tube('MetalIron', [(x, low, z), (x + 0.02, low - 0.12, z), (x + 0.16, low - 0.2, z), (x + 0.2, low - 0.06, z)], [0.04, 0.04, 0.035, 0], 4)
    spikes(r, ('BrimstoneRock', 'BrimstoneDark'), 50, 1.7, 3.9)
    # A summoner's ring burnt into the floor.
    n = 40
    ring = lambda q0, q1, m: [r.poly(m, [(q * math.cos(TAU * a / n), 0.02, q * math.sin(TAU * a / n)) for q, a in ((q0, k), (q0, k + 1), (q1, k + 1), (q1, k))]) for k in range(n)]
    ring(3.4, 3.55, 'GlowVein'), ring(2.85, 2.93, 'GlowVein')
    for k in range(5):
        a, b = TAU * k / 5 + 0.3, TAU * (k + 2) / 5 + 0.3
        p, q = Vector((2.88 * math.cos(a), 2.88 * math.sin(a))), Vector((2.88 * math.cos(b), 2.88 * math.sin(b)))
        d = (q - p).normalized() * 0.05
        r.poly('GlowVein', [(p.x - d.y, 0.025, p.y + d.x), (p.x + d.y, 0.025, p.y - d.x), (q.x + d.y, 0.025, q.y - d.x), (q.x - d.y, 0.025, q.y + d.x)])
    r.light((0, 0.7, 0), BLOOD)
    return r


ROOMS = [gaol, crypt, greathall, cells, torture, chapel, catacombs, armoury, cellars, divan, alcazar, geode, grotto, maw, brimstone]


def main():
    asked = [a for a in sys.argv[1:] if not a.startswith('--')]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    file = ROOT / 'data/delver/roomArt.json'
    art = json.loads(file.read_text())
    for make in ROOMS:
        if asked and make.__name__ not in asked:
            continue
        r = make()
        out = r.write()
        art[r.name] = {'lights': r.lights}
        print(f'{r.name}: {r.triangles()} triangles, {len({m for _, m in r.faces})} materials, {len(r.lights)} lights, {out.stat().st_size // 1024} kB')
    one = lambda e: '{ "lights": [\n%s\n  ] }' % (',\n'.join('    ' + json.dumps(l) for l in e['lights']))
    file.write_text('{\n' + ',\n'.join(f'  {json.dumps(k)}: {one(art[k])}' for k in sorted(art)) + '\n}\n')
    if '--save' in sys.argv:
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / 'art/rooms.blend'), compress=True)


if __name__ == '__main__':
    main()
