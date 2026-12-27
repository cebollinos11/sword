"""
The kit the themed Delver rooms are modelled with (art/build_rooms.py; docs/plans/room-art.md): a room's file read back, shapes in the game's own
frame (x east, y up, z north, metres, the room's centre at the origin), and the writing of its model. Runs on Blender as a Python module (bpy).

A shape is laid as polygons into (node, material). Nodes: `base`, `door_<side>`, `wall_<side>` (src/render/roomArt.ts).
"""
import json
import math
import random
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

ROOT = Path(__file__).resolve().parent.parent
TAU = math.tau
# Below REACH over the floor nothing stands further than OUT from a wall, a Block or a Platform's side (m): a Fighter would walk through it.
REACH, OUT = 3.9, 0.4

# Name -> (colour, emissive colour, strength). `Room_<Surface><Variant>`: triplanar.ts textures it by name; the flat ones are named for what FLAT lists.
MATERIALS = {
    # Castle.
    'KeepLight': (0x9a9288,), 'KeepDark': (0x5e5852,), 'DungeonBlock': (0x6a625c,), 'PlanksDark': (0x5a402a,), 'PlanksStraw': (0xb0924e,),
    'MetalIron': (0x3c3e44,), 'ClothRed': (0x8a1f1c,), 'ClothGold': (0xc89a3a,), 'ClothBlue': (0x24406e,),
    'GlowMoon': (0x9cc4ff, 0x5c90ff, 1.3), 'GlowRuby': (0xff6a5a, 0xd8281c, 1.2), 'GlowAmber': (0xffcf7a, 0xff9a2c, 1.5), 'Fire': (0xffa040, 0xff8a2a, 3),
    'KeepWall': (0x746c64,), 'KeepShade': (0x26221f,), 'KeepSlab': (0x6e665e,), 'KeepTrim': (0xaaa195,), 'KeepPale': (0xaca28f,), 'MetalBlade': (0x9aa2ac,),
    # Palace.
    'PalaceStucco': (0xe2c08a,), 'PalaceRed': (0xa8442c,), 'MarbleWhite': (0xe6dcc8,), 'MarbleGreen': (0x4e7a68,), 'ZelligeBlue': (0x5f86a0,), 'ZelligeTeal': (0x4f9a8c,),
    'CarpetRed': (0x9c3a30,), 'CarpetBlue': (0x3a4a86,), 'GoldLeaf': (0xe0aa3c, 0x6a4208, 0.6), 'ClothPurple': (0x6a2c6e,), 'ClothTeal': (0x1f7a78,), 'ClothSaffron': (0xd88a24,),
    'WaterBasin': (0x2f9ab0, 0x0c4a60, 0.8), 'LeafPalm': (0x4c8a3c,), 'BarkPalm': (0x7a5c3c,),
    # Cave.
    'GeodeRock': (0x5c5684,), 'GeodeDeep': (0x3e3a62,), 'GeodeMoss': (0x4a7468,),
    'CrystalCyan': (0x7ae8ff, 0x1c9ad8, 1.0), 'CrystalViolet': (0xc890ff, 0x7a34e0, 1.0), 'CrystalPale': (0xe8f4ff, 0x6a9ce0, 0.9),
    'ShroomStem': (0xd8ccb8, 0x2c3a34, 0.5), 'ShroomCap': (0x8a3a8c, 0x401048, 0.7), 'ShroomTeal': (0x2c8a8c, 0x0c4848, 0.7), 'GlowSpore': (0x9cffcc, 0x3cf0a0, 1.5), 'GlowPink': (0xffa8e0, 0xff50b8, 1.4),
    # Hell.
    'BrimstoneRock': (0x6a3428,), 'BrimstoneDark': (0x34201c,), 'ObsidianSpire': (0x38302f,), 'Bone': (0xcdbb98,), 'BoneOld': (0x94805f,), 'BoneDark': (0x2a1c18,),
    'GlowVein': (0xff7a2a, 0xff4a10, 2.2), 'GlowEye': (0xffe070, 0xffb020, 3), 'Lava': (0xff4a0f, 0xff4a0f, 2.2),
}


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


class Room:
    """A room's file, and the model being laid for it."""

    def __init__(self, name, theme):
        raw = json.loads((ROOT / f'data/delver/rooms/{name}.json').read_text())
        self.name, self.theme, self.raw = name, theme, raw
        self.hw, self.hd = raw['half']
        self.doors = {s: lv * 2 for s, lv in raw['doorways'].items()}
        self.brushes = {b['id']: b for b in raw['brushes']}
        floors = [0, *self.doors.values()] + [b.get('top', b.get('hi', 0)) for b in raw['brushes'] if b['kind'] in ('platform', 'ramp')]
        self.top = max(floors) + 6
        self.faces = {}
        self.lights = []
        self.node = 'base'
        self.rng = random.Random(name)

    # --- reading the room ---------------------------------------------------------------------------------------------------------------
    def block(self, bid):
        """The middle (x, z) of Block `bid`."""
        r = self.brushes[bid]['rect']
        return (r['x0'] + r['x1']) / 2, (r['z0'] + r['z1']) / 2

    def floor(self, x, z):
        y = 0
        for b in self.raw['brushes']:
            if b['kind'] not in ('platform', 'ramp'):
                continue
            if 'outline' in b:
                o = b['outline']
                inside = all((q['x'] - p['x']) * (z - p['z']) - (q['z'] - p['z']) * (x - p['x']) >= 0 for p, q in zip(o, o[1:] + o[:1]))
                if inside:
                    y = b['top']
                continue
            r = b['rect']
            if r['x0'] <= x <= r['x1'] and r['z0'] <= z <= r['z1']:
                if b['kind'] == 'platform':
                    y = b['top']
                else:
                    t = {'n': (z - r['z0']) / (r['z1'] - r['z0']), 's': (r['z1'] - z) / (r['z1'] - r['z0']), 'e': (x - r['x0']) / (r['x1'] - r['x0']), 'w': (r['x1'] - x) / (r['x1'] - r['x0'])}[b['up']]
                    y = lerp(b['lo'], b['hi'], t)
        return y

    # --- frames: (u, y, d) to the room's (x, y, z) --------------------------------------------------------------------------------------
    def wall(self, side):
        """Along wall `side` (u, from its middle), up (y), and out of it into the room (d)."""
        hw, hd = self.hw, self.hd
        return {'n': lambda u, y, d: (u, y, hd - d), 's': lambda u, y, d: (u, y, -hd + d), 'e': lambda u, y, d: (hw - d, y, u), 'w': lambda u, y, d: (-hw + d, y, u)}[side]

    def half_of(self, side):
        return self.hw if side in 'ns' else self.hd

    def wall_floor(self, side, u, d=0.3):
        x, _, z = self.wall(side)(u, 0, d)
        return self.floor(x, z)

    # --- laying shapes -----------------------------------------------------------------------------------------------------------------
    def poly(self, mat, pts):
        self.faces.setdefault((self.node, mat), []).append([tuple(p) for p in pts])

    def light(self, p, colour):
        self.lights.append({'node': self.node, 'at': [round(v, 2) for v in p], 'colour': colour})

    def hexa(self, mat, c):
        """A solid of eight corners: four round its bottom, the four over them."""
        a, b, cc, d, e, f, g, h = c
        for q in ((d, cc, b, a), (e, f, g, h), (a, b, f, e), (b, cc, g, f), (cc, d, h, g), (d, a, e, h)):
            self.poly(mat, q)

    def box(self, mat, x0, y0, z0, x1, y1, z1, fr=None):
        fr = fr or (lambda x, y, z: (x, y, z))
        self.hexa(mat, [fr(*p) for p in ((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), (x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1))])

    def taper(self, mat, u0, u1, y0, y1, d0, d1, top=0.5, fr=None):
        """A box drawn in to `top` of its width and depth (from its wall side) at its top: a corbel upside down, a plinth."""
        fr = fr or (lambda x, y, z: (x, y, z))
        m = (u0 + u1) / 2
        n = [lerp(m, u, top) for u in (u0, u1)]
        e = lerp(d0, d1, top)
        self.hexa(mat, [fr(*p) for p in ((u0, y0, d0), (u1, y0, d0), (u1, y0, d1), (u0, y0, d1), (n[0], y1, d0), (n[1], y1, d0), (n[1], y1, e), (n[0], y1, e))])

    def lathe(self, mat, x, z, profile, n=8, turn=None, squash=(1, 1), caps=True, fr=None):
        """A turned shape round the vertical at (x, z): `profile` its (radius, y) from the bottom up."""
        fr = fr or (lambda a, y, b: (a, y, b))
        turn = math.pi / n if turn is None else turn
        rings = [[fr(x + r * squash[0] * math.cos(turn + TAU * k / n), y, z + r * squash[1] * math.sin(turn + TAU * k / n)) for k in range(n)] for r, y in profile]
        for (r0, _), (r1, _), a, b in zip(profile, profile[1:], rings, rings[1:]):
            for k in range(n):
                j = (k + 1) % n
                if r0 < 1e-4:
                    self.poly(mat, (a[0], b[j], b[k]))
                elif r1 < 1e-4:
                    self.poly(mat, (a[k], a[j], b[0]))
                else:
                    self.poly(mat, (a[k], a[j], b[j], b[k]))
        if caps:
            if profile[0][0] > 1e-4:
                self.poly(mat, rings[0][::-1])
            if profile[-1][0] > 1e-4:
                self.poly(mat, rings[-1])

    def tube(self, mat, pts, radii, n=5, flat=1.0):
        """A round bar along `pts`, `radii` thick at each (a number for all): a chain, a rib, a horn (ending in 0)."""
        pts = [Vector(p) for p in pts]
        radii = [radii] * len(pts) if isinstance(radii, (int, float)) else radii
        side = None
        rings = []
        for k, p in enumerate(pts):
            t = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
            ref = side if side is not None else (Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0)))
            side = (ref - t * ref.dot(t)).normalized()
            up = t.cross(side)
            rings.append([p + (side * math.cos(TAU * j / n) + up * math.sin(TAU * j / n) * flat) * radii[k] for j in range(n)])
        for k in range(len(rings) - 1):
            for j in range(n):
                i = (j + 1) % n
                if radii[k + 1] < 1e-4:
                    self.poly(mat, (rings[k][j], rings[k][i], pts[k + 1]))
                elif radii[k] < 1e-4:
                    self.poly(mat, (pts[k], rings[k + 1][i], rings[k + 1][j]))
                else:
                    self.poly(mat, (rings[k][j], rings[k][i], rings[k + 1][i], rings[k + 1][j]))
        if radii[0] > 1e-4:
            self.poly(mat, rings[0][::-1])
        if radii[-1] > 1e-4:
            self.poly(mat, rings[-1])

    def chain(self, p, q, r=0.05):
        """A chain from `p` to `q`: flat links, turn about."""
        p, q = Vector(p), Vector(q)
        n = max(2, round((q - p).length / 0.24))
        t = (q - p).normalized()
        a = Vector((1, 0, 0)) if abs(t.x) < 0.8 else Vector((0, 0, 1))
        a = (a - t * a.dot(t)).normalized()
        b = t.cross(a)
        for k in range(n):
            c = p.lerp(q, (k + 0.5) / n)
            w = a if k % 2 else b
            h = t * ((q - p).length / n * 0.62)
            v = (b if k % 2 else a) * r * 0.5
            self.hexa('MetalIron', [c - h - w * r - v, c - h + w * r - v, c - h + w * r + v, c - h - w * r + v, c + h - w * r - v, c + h + w * r - v, c + h + w * r + v, c + h - w * r + v])

    def rock(self, mat, c, size, seed=0, sub=1, rough=0.28):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
        for v in bm.verts:
            v.co *= 1 + rough * noise.noise(v.co * 1.7 + Vector((seed * 3.1, seed * 1.7, seed)))
        for f in bm.faces:
            self.poly(mat, [(c[0] + v.co.x * size[0], c[1] + v.co.y * size[1], c[2] + v.co.z * size[2]) for v in f.verts])
        bm.free()

    def crystal(self, mat, base, way, length, r, n=6):
        """A six-sided crystal from `base`, `length` long the way `way` points, `r` thick, cut to a point."""
        base, t = Vector(base), Vector(way).normalized()
        a = (Vector((1, 0, 0)) if abs(t.x) < 0.8 else Vector((0, 0, 1)))
        a = (a - t * a.dot(t)).normalized()
        b = t.cross(a)
        phase = self.rng.random() * TAU
        rings = [[base + t * length * h + (a * math.cos(phase + TAU * k / n) + b * math.sin(phase + TAU * k / n)) * r * w for k in range(n)] for h, w in ((0, 0.8), (0.55, 1.0), (0.8, 0.86))]
        tip = base + t * length + a * r * 0.15
        for lo, hi in zip(rings, rings[1:]):
            for k in range(n):
                self.poly(mat, (lo[k], lo[(k + 1) % n], hi[(k + 1) % n], hi[k]))
        for k in range(n):
            self.poly(mat, (rings[-1][k], rings[-1][(k + 1) % n], tip))

    def sheet(self, mat, fr, us, ys, depth, skip=None):
        """A skin over a wall (or a ceiling): a grid of `us` by `ys`, stood `depth(u, y)` out; `mat` a name or a function of a cell's middle."""
        at = [[fr(u, y, depth(u, y)) for y in ys] for u in us]
        for i in range(len(us) - 1):
            for j in range(len(ys) - 1):
                u, y = (us[i] + us[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
                if skip and skip(u, y):
                    continue
                m = mat(u, y) if callable(mat) else mat
                a, b, c, d = at[i][j], at[i + 1][j], at[i + 1][j + 1], at[i][j + 1]
                if (i + j) % 2:
                    self.poly(m, (a, b, c)), self.poly(m, (a, c, d))
                else:
                    self.poly(m, (a, b, d)), self.poly(m, (b, c, d))

    # --- arches ------------------------------------------------------------------------------------------------------------------------
    @staticmethod
    def curve(kind, width, spring, n, rise=1.0):
        """The inside of an arch `width` across springing at height `spring`: n + 1 points (u, y) from left to right, each with its way out (`rise`: a flat one's height)."""
        h = width / 2
        out = []
        if kind == 'flat':
            r = (h * h + rise * rise) / (2 * rise)
            full = math.asin(h / r)
            for k in range(n + 1):
                a = lerp(-full, full, k / n)
                out.append(((r * math.sin(a), spring + rise - r + r * math.cos(a)), (math.sin(a), math.cos(a))))
            return out
        if kind == 'pointed':
            r = width * 0.86
            c = r - h
            full = math.acos(c / r)
            for k in range(n // 2 + 1):
                a = full * k / (n // 2)
                out.append(((c - r * math.cos(a), spring + r * math.sin(a)), (-math.cos(a), math.sin(a))))
            return out + [((-u, y), (-nu, ny)) for (u, y), (nu, ny) in out[-2::-1]]
        lean = math.radians(28) if kind == 'horseshoe' else 0
        r = h / math.cos(lean)
        cy = spring + r * math.sin(lean)
        for k in range(n + 1):
            a = lerp(math.pi + lean, -lean, k / n)
            out.append(((r * math.cos(a), cy + r * math.sin(a)), (math.cos(a), math.sin(a))))
        return out

    def arch(self, mats, fr, kind, width, spring, thick, d0, d1, n=10, u=0, fill=None, fill_top=None, half=None, rise=1.0):
        """An arch of voussoirs in turn about `mats`, `thick` deep, from d0 to d1; `fill`: the wall over it, up to `fill_top`, `half` wide each way."""
        c = self.curve(kind, width, spring, n, rise)
        for k in range(len(c) - 1):
            (p, pn), (q, qn) = c[k], c[k + 1]
            inn = [(p[0] + u, p[1]), (q[0] + u, q[1])]
            outer = [(p[0] + pn[0] * thick + u, p[1] + pn[1] * thick), (q[0] + qn[0] * thick + u, q[1] + qn[1] * thick)]
            m = mats[k % len(mats)]
            ring = [inn[0], inn[1], outer[1], outer[0]]
            self.hexa(m, [fr(a, y, d0) for a, y in ring] + [fr(a, y, d1) for a, y in ring])
            if fill and qn[1] >= -0.01 and pn[1] >= -0.01:
                top = fill_top
                quad = [outer[0], outer[1], (outer[1][0], top), (outer[0][0], top)]
                self.hexa(fill, [fr(a, y, lerp(d0, d1, 0.15)) for a, y in quad] + [fr(a, y, lerp(d0, d1, 0.85)) for a, y in quad])
        if fill and half:
            reach = max(abs(p[0] + pn[0] * thick) for p, pn in c)
            for s in (-1, 1):
                a, b = sorted((s * reach + u, s * half + u))
                if b - a > 0.02:
                    self.box(fill, a, spring + thick, lerp(d0, d1, 0.15), b, fill_top, lerp(d0, d1, 0.85), fr)

    # --- keeping it out of the way ----------------------------------------------------------------------------------------------------
    def solid(self, x, z, y, floor):
        """Whether (x, z) is in something solid at height `y`: a wall, a Block, or a Platform or Ramp over `floor` (src/render/roomArt.test.ts's solidAt)."""
        if abs(x) >= self.hw or abs(z) >= self.hd:
            return True
        for b in self.raw['brushes']:
            if b['kind'] == 'block' and b['rect']['x0'] <= x <= b['rect']['x1'] and b['rect']['z0'] <= z <= b['rect']['z1']:
                return True
            if b['kind'] == 'rail' and b['y'] - 0.1 < y <= b['y'] + b['height'] + 0.9:
                (ax, az), (bx, bz) = ((b[k]['x'], b[k]['z']) for k in 'ab')
                if abs(x - ax) <= 0.06 and min(az, bz) <= z <= max(az, bz) and ax == bx or abs(z - az) <= 0.06 and min(ax, bx) <= x <= max(ax, bx) and az == bz:
                    return True
        there = self.floor(x, z)
        return there > floor + 0.3 and y <= there + 0.25

    def tucked(self, p):
        """`p`, drawn back to `OUT` from the nearest solid if it stands further out within a Fighter's reach."""
        x, y, z = p
        floor = self.floor(x, z)
        if y >= floor + REACH or y < floor or self.solid(x, z, y, floor):
            return p
        for k in range(1, 50):
            d = k * 0.04
            for j in range(24):
                c, s = math.cos(TAU * j / 24), math.sin(TAU * j / 24)
                if self.solid(x + d * c, z + d * s, y, floor):
                    back = max(0.0, d - OUT)
                    return (x + back * c, y, z + back * s)
        return p

    def tuck(self):
        """Every shape but what lies flat on the floor, tucked."""
        seen = {}
        for polys in self.faces.values():
            for pts in polys:
                if all(p[1] <= self.floor(p[0], p[2]) + 0.06 for p in pts):
                    continue
                for k, p in enumerate(pts):
                    key = tuple(round(v, 4) for v in p)
                    if key not in seen:
                        seen[key] = self.tucked(p)
                    pts[k] = seen[key]

    # --- writing it --------------------------------------------------------------------------------------------------------------------
    def triangles(self):
        return sum(len(p) - 2 for ps in self.faces.values() for p in ps)

    def write(self):
        """The room's Blender collection (kept, for art/rooms.blend) and its .glb."""
        self.tuck()
        return self.export(ROOT / f'public/models/rooms/{self.name}.glb')

    def export(self, out):
        col = bpy.data.collections.new(self.name)
        bpy.context.scene.collection.children.link(col)
        objects = []
        for node in sorted({n for n, _ in self.faces}):
            mats = sorted(m for n, m in self.faces if n == node)
            bm = bmesh.new()
            for slot, m in enumerate(mats):
                for pts in self.faces[node, m]:
                    # The game's (x, y, z) is Blender's (x, -z, y).
                    f = bm.faces.new([bm.verts.new((p[0], -p[2], p[1])) for p in pts])
                    f.material_index = slot
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
            bmesh.ops.dissolve_degenerate(bm, dist=1e-4, edges=bm.edges)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            mesh = bpy.data.meshes.new(f'{self.name}_{node}')
            bm.to_mesh(mesh)
            bm.free()
            for m in mats:
                mesh.materials.append(material(m))
            o = bpy.data.objects.new(node, mesh)
            col.objects.link(o)
            objects.append(o)
        bpy.ops.object.select_all(action='DESELECT')
        for o in objects:
            o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', use_selection=True, export_yup=True, export_normals=False, export_texcoords=False, export_animations=False, export_skins=False)
        # The next room's nodes take the same names.
        for o in objects:
            o.name = f'{self.name}.{o.name}'
        return out


def material(name):
    full = f'Room_{name}'
    m = bpy.data.materials.get(full)
    if m:
        return m
    colour, *glow = MATERIALS[name]
    lin = lambda h: tuple(((c / 255) / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4) for c in (h >> 16 & 255, h >> 8 & 255, h & 255)) + (1,)
    m = bpy.data.materials.new(full)
    m.use_nodes = True
    m.diffuse_color = lin(colour)
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = lin(colour)
    b.inputs['Roughness'].default_value = 1
    b.inputs['Metallic'].default_value = 0
    if glow:
        b.inputs['Emission Color'].default_value = lin(glow[0])
        b.inputs['Emission Strength'].default_value = glow[1]
    return m


def lumps(x, y, seed, size=2.2):
    """Smooth lumps in 0 to 1."""
    p = Vector((x / size, y / size, seed * 7.3))
    return max(0.0, min(1.0, 0.5 + 0.62 * noise.noise(p) + 0.3 * noise.noise(p * 2.3)))


def steps(a, b, d):
    n = max(1, round((b - a) / d))
    return [lerp(a, b, k / n) for k in range(n + 1)]


class Kit(Room):
    """The parts of a theme's kit (art/build_castle_kit.py; src/render/themeKit.ts lays them): a node a part, each in its own frame, (u along, y up, d out of its wall)."""

    def __init__(self, name):
        self.name, self.theme = name, name
        self.faces, self.lights, self.node = {}, [], None
        self.rng = random.Random(name)
        self.hidden = {}

    def part(self, name, *hidden):
        """Lay the next shapes into part `name`; no face lying wholly in one of the planes `hidden` ((axis, at) each) is kept: it is against a wall, or another part."""
        self.node = name
        self.hidden[name] = hidden

    def write(self):
        for (node, _), polys in self.faces.items():
            for axis, at in self.hidden.get(node, ()):
                polys[:] = [pts for pts in polys if not all(abs(p[axis] - at) < 1e-3 for p in pts)]
        # Each part's bounds (x0, y0, z0, x1, y1, z1), for the layout and its test, neither of which reads the .glb.
        bounds = {}
        for (node, _), polys in self.faces.items():
            b = bounds.setdefault(node, [1e9] * 3 + [-1e9] * 3)
            for pts in polys:
                for q in pts:
                    for a in range(3):
                        b[a], b[a + 3] = min(b[a], q[a]), max(b[a + 3], q[a])
        rows = ',\n'.join(f'  "{k}": [{", ".join(f"{v:g}" for v in (round(x, 3) + 0.0 for x in b))}]' for k, b in bounds.items())
        (ROOT / f'data/delver/{self.name}Kit.json').write_text('{\n' + rows + '\n}\n')
        return self.export(ROOT / f'public/models/kits/{self.name}.glb')
