"""
Draws Body models outside the game, for judging them by eye (art/preview_body.py): reads the exported .glb, puts its bones where
src/render/bodyRig.ts would for a pose of the real Simulation (art/poses.json), and draws it matte in the menu portrait's light with
a small software rasteriser, so it needs no graphics card. Needs `pip install numpy numba pillow`.
"""
import io
import json
import math
import os
import struct

import numpy as np
from numba import njit
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
POSES = json.load(open(os.path.join(HERE, 'poses.json')))
RED, BLUE, NEUTRAL = 0xb3261e, 0x2f62c4, 0x8a8f99
FIST, GRIP_REACH, GRIP_FULL = 0.03, 0.05, 0.01  # as src/render/bodyRig.ts


def srgb_to_linear(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def colour(h):
    return srgb_to_linear(np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255)

# ---------------------------------------------------------------- the model file


class Glb:
    """A Body model's triangles, texture, weights and bones, as its .glb has them (y up, facing +z)."""

    def __init__(self, path):
        raw = open(path, 'rb').read()
        n = struct.unpack('<I', raw[12:16])[0]
        g = json.loads(raw[20:20 + n])
        blob = raw[28 + n:]
        TYPES = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
        SIZE = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

        def read(i):
            a = g['accessors'][i]
            v = g['bufferViews'][a['bufferView']]
            t, k = np.dtype(TYPES[a['componentType']]), SIZE[a['type']]
            start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
            stride = v.get('byteStride', t.itemsize * k)
            if stride == t.itemsize * k:
                out = np.frombuffer(blob, t, a['count'] * k, start).reshape(a['count'], k)
            else:
                out = np.stack([np.frombuffer(blob, t, k, start + stride * r) for r in range(a['count'])])
            out = out.astype(float) if t.kind == 'f' or a.get('normalized') else out.astype(int)
            return out / {'u1': 255.0, 'u2': 65535.0}.get(t.str.lstrip('<|'), 1.0) if a.get('normalized') else out

        nodes = g['nodes']
        world = [None] * len(nodes)

        def walk(i, parent):
            nd = nodes[i]
            m = np.eye(4)
            if 'matrix' in nd:
                m = np.array(nd['matrix'], float).reshape(4, 4).T
            else:
                x, y, z, w = nd.get('rotation', (0, 0, 0, 1))
                r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                              [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
                m[:3, :3] = r * np.array(nd.get('scale', (1, 1, 1)))
                m[:3, 3] = nd.get('translation', (0, 0, 0))
            world[i] = parent @ m
            for c in nd.get('children', []):
                walk(c, world[i])

        for r in g['scenes'][0]['nodes']:
            walk(r, np.eye(4))
        skin = g['skins'][0]
        self.names = [nodes[j]['name'] for j in skin['joints']]
        self.bind = np.array([world[j] for j in skin['joints']])
        self.inverse = read(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        images = []
        for im in g.get('images', []):
            v = g['bufferViews'][im['bufferView']]
            px = Image.open(io.BytesIO(blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']])).convert('RGB')
            images.append(srgb_to_linear(np.asarray(px) / 255.0))
        self.parts, self.triangles, self.materials = [], 0, []
        for nd in nodes:
            if 'mesh' not in nd:
                continue
            for p in g['meshes'][nd['mesh']]['primitives']:
                at, mat = p['attributes'], g['materials'][p['material']]
                pbr = mat.get('pbrMetallicRoughness', {})
                tex = pbr.get('baseColorTexture')
                P = read(at['POSITION'])
                self.materials.append(mat['name'])
                part = {'P': P, 'N': read(at['NORMAL']), 'uv': read(at['TEXCOORD_0']) if 'TEXCOORD_0' in at else np.zeros((len(P), 2)), 'J': read(at['JOINTS_0']), 'W': read(at['WEIGHTS_0']),
                        'F': read(p['indices']).reshape(-1, 3), 'team': mat['name'].endswith('_Skirt'), 'near': bool(tex) and g.get('samplers', [{}])[g['textures'][tex['index']].get('sampler', 0)].get('magFilter') == 9728, 'double': mat.get('doubleSided', False),
                        'colour': np.array(pbr.get('baseColorFactor', (1, 1, 1, 1))[:3]), 'image': images[g['textures'][tex['index']]['source']] if tex else np.ones((1, 1, 3))}
                self.triangles += len(part['F'])
                self.parts.append(part)

    def posed(self, pose, size=1.0):
        """[(points, normals)] of each part in a pose of poses.json, for a body `size` times the standard."""
        joints = {k: np.array(p, float) for k, p in pose['joints'].items()}
        blades = [np.array(pose[k], float) if k in pose else None for k in ('blade', 'offBlade')]
        frames, rest = bone_frames(joints, *blades), bone_frames({k: np.array(p, float) for k, p in POSES['rest']['joints'].items()}, None, None)
        M = np.zeros((len(self.names), 4, 4))
        for i, name in enumerate(self.names):
            origin, rot = frames[name]
            bind = self.bind[i][:3, :3] / np.linalg.norm(self.bind[i][:3, :3], axis=0)
            m = np.eye(4)
            m[:3, :3] = rot @ rest[name][1].T @ bind
            m[:3, 3] = origin
            M[i] = m @ self.inverse[i]
        out = []
        for p in self.parts:
            S = (M[p['J']] * p['W'][..., None, None]).sum(1)
            q = np.einsum('nij,nj->ni', S[:, :3, :3], p['P']) + S[:, :3, 3]
            n = np.einsum('nij,nj->ni', S[:, :3, :3], p['N'])
            out.append((q * size, n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)))
        return out


def _unit(v):
    return v / max(np.linalg.norm(v), 1e-12)


def _frame(along, toward):
    x = _unit(along)
    y = toward - x * (toward @ x)
    if y @ y < 1e-12:
        y = np.array([0, 1.0, 0]) - x * x[1]
    y = _unit(y)
    return np.stack([x, y, np.cross(x, y)], 1)


def _grip(side, elbow, hand, blade):
    axis = _unit(blade[1] - blade[0])
    off = hand - blade[0]
    hold = np.clip((GRIP_REACH - np.linalg.norm(off - axis * (off @ axis))) / (GRIP_REACH - GRIP_FULL), 0, 1)
    fore = _unit(hand - elbow)
    fingers = fore - axis * (fore @ axis)
    if hold == 0 or fingers @ fingers < 1e-6:
        return None
    fingers = _unit(fingers)
    return hand - fingers * FIST, _frame(fingers, axis if side == 'R' else -axis), hold


def bone_frames(j, blade, off_blade):
    """`boneFrames` of src/render/bodyRig.ts: each bone's origin and rotation (a hand part-way onto its grip snaps to the nearer)."""
    hips_left, shoulder_left = j['leftHip'] - j['rightHip'], _unit(j['leftShoulder'] - j['rightShoulder'])
    spine_up, up = _unit(j['chest'] - j['pelvis']), np.array([0, 1.0, 0])
    forward, chest_forward = _unit(np.cross(hips_left, up)), _unit(np.cross(shoulder_left, spine_up))
    f = {'hips': (j['pelvis'], _frame(hips_left, up)), 'spine': (j['pelvis'], _frame(spine_up, shoulder_left)), 'head': (j['chest'], _frame(j['head'] - j['chest'], shoulder_left))}
    for s, side, out in (('L', 'left', 1), ('R', 'right', -1)):
        sh, el, ha = (j[side + k] for k in ('Shoulder', 'Elbow', 'Hand'))
        pole = shoulder_left * 0.6 * out - spine_up - chest_forward * 0.4
        hinge = np.cross(ha - sh, pole)
        fore = _frame(ha - el, hinge)
        f[f'upperArm_{s}'], f[f'forearm_{s}'], f[f'hand_{s}'] = (sh, _frame(el - sh, hinge)), (el, fore), (ha, fore)
        held = off_blade if s == 'L' and off_blade is not None else blade
        g = _grip(s, el, ha, held) if held is not None else None
        if g and g[2] > 0.5:
            f[f'hand_{s}'] = g[:2]
        hip, knee, ankle = (j[side + k] for k in ('Hip', 'Knee', 'Ankle'))
        hinge = np.cross(ankle - hip, forward)
        f[f'thigh_{s}'], f[f'shin_{s}'] = (hip, _frame(knee - hip, hinge)), (knee, _frame(ankle - knee, hinge))
        f[f'foot_{s}'] = (ankle, _frame(j[side + 'Toe'] - ankle, hinge))
    return f

# ---------------------------------------------------------------- drawing


@njit(cache=True)
def _fill(S, W, N, UV, F, tex, tint, black, eye_side, image, depth, lights, colours, sky, ground, near):
    H, Wd = depth.shape
    th, tw = tex.shape[0], tex.shape[1]
    for f in range(F.shape[0]):
        a, b, c = F[f]
        ax, ay, bx, by, cx, cy = S[a, 0], S[a, 1], S[b, 0], S[b, 1], S[c, 0], S[c, 1]
        area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if abs(area) < 1e-9 or W[a] <= 0.02 or W[b] <= 0.02 or W[c] <= 0.02:
            continue
        flip = 1.0 if area * eye_side > 0 else -1.0
        x0, x1 = max(0, int(min(ax, bx, cx))), min(Wd - 1, int(max(ax, bx, cx)) + 1)
        y0, y1 = max(0, int(min(ay, by, cy))), min(H - 1, int(max(ay, by, cy)) + 1)
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                px, py = x + 0.5, y + 0.5
                wa = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area
                wb = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area
                wc = 1 - wa - wb
                if wa < 0 or wb < 0 or wc < 0:
                    continue
                q = wa / W[a] + wb / W[b] + wc / W[c]
                if q <= depth[y, x]:
                    continue
                depth[y, x] = q
                if black:
                    image[y, x, 0] = image[y, x, 1] = image[y, x, 2] = 0.0
                    continue
                ka, kb, kc = wa / W[a] / q, wb / W[b] / q, wc / W[c] / q
                nx = flip * (ka * N[a, 0] + kb * N[b, 0] + kc * N[c, 0])
                ny = flip * (ka * N[a, 1] + kb * N[b, 1] + kc * N[c, 1])
                nz = flip * (ka * N[a, 2] + kb * N[b, 2] + kc * N[c, 2])
                ln = max((nx * nx + ny * ny + nz * nz) ** 0.5, 1e-9)
                nx, ny, nz = nx / ln, ny / ln, nz / ln
                tu = (ka * UV[a, 0] + kb * UV[b, 0] + kc * UV[c, 0]) * tw - 0.5
                tv = (ka * UV[a, 1] + kb * UV[b, 1] + kc * UV[c, 1]) * th - 0.5
                iu, iv = int(np.floor(tu)), int(np.floor(tv))
                fu, fv = tu - iu, tv - iv
                if near:
                    fu, fv = 1.0 if fu >= 0.5 else 0.0, 1.0 if fv >= 0.5 else 0.0
                h = 0.5 + 0.5 * ny
                for i in range(3):
                    t = 0.0
                    for du in range(2):
                        for dv in range(2):
                            t += (fu if du else 1 - fu) * (fv if dv else 1 - fv) * tex[(iv + dv) % th, (iu + du) % tw, i]
                    light = ground[i] + (sky[i] - ground[i]) * h
                    for k in range(lights.shape[0]):
                        light += colours[k, i] * max(0.0, nx * lights[k, 0] + ny * lights[k, 1] + nz * lights[k, 2])
                    image[y, x, i] = t * tint[i] * light / np.pi


class View:
    """A picture being drawn: a camera at `eye` looking at `at`, `fov` degrees high (or, with `height`, near enough parallel: that many metres high)."""

    def __init__(self, size, eye, at, fov=None, height=None, back=(0.30, 0.32, 0.36), black=False, over=2):
        self.w, self.h, self.over, self.black = size[0] * over, size[1] * over, over, black
        eye, at = np.array(eye, float), np.array(at, float)
        if height:
            eye = at + _unit(eye - at) * height * 9
            fov = math.degrees(2 * math.atan(0.5 / 9))
        z = _unit(at - eye)
        x = _unit(np.cross(z, [0, 1.0, 0]))
        self.eye, self.axes = eye, np.stack([x, np.cross(x, z), z])
        self.focal = self.h / 2 / math.tan(math.radians(fov) / 2)
        self.image = np.zeros((self.h, self.w, 3)) + (np.array([0.55, 0.57, 0.60]) if black else srgb_to_linear(back))
        self.depth = np.zeros((self.h, self.w))
        # The menu portrait's light (src/render/portrait.ts), turned with the camera so every view is lit alike.
        flat = _unit(np.array([z[0], 0, z[2]]))
        side = np.array([-flat[2], 0, flat[0]])
        world = lambda v: _unit(side * v[0] + np.array([0, v[1], 0]) - flat * v[2])
        self.lights = np.stack([world((3, 5, 4)), world((-4, 3, -5))])
        self.colours = np.stack([colour(0xffe8cc) * 2.2, colour(0x9fc0ff) * 1.6])
        self.sky, self.ground = colour(0xdde6ff) * 1.4, colour(0x3a3226) * 1.4

    def mesh(self, P, N, UV, F, tex, tint, shift=(0, 0, 0), near=False):
        q = (P + np.array(shift) - self.eye) @ self.axes.T
        w = q[:, 2]
        safe = np.maximum(w, 1e-3)
        S = np.stack([self.w / 2 + q[:, 0] / safe * self.focal, self.h / 2 - q[:, 1] / safe * self.focal], 1)
        _fill(S, w, N, UV, F, tex, np.asarray(tint, float), self.black, -1.0, self.image, self.depth, self.lights, self.colours, self.sky, self.ground, near)

    def body(self, glb, pose, team=NEUTRAL, size=1.0, yaw=0.0, x=0.0, z=0.0, weapon=True):
        """A Body in `pose` (a name in poses.json), turned `yaw` degrees to its left, standing at (x, z)."""
        pose = POSES[pose] if isinstance(pose, str) else pose
        a = math.radians(yaw)
        R = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
        for part, (P, N) in zip(glb.parts, glb.posed(pose, size)):
            self.mesh(P @ R.T, N @ R.T, part['uv'], part['F'], part['image'], colour(team) if part['team'] else part['colour'], (x, 0, z), part['near'])
        for k in ('blade', 'offBlade'):
            if weapon and k in pose:
                hilt, tip = np.array(pose[k], float) * size
                for P, N, F, c in _weapon(hilt, tip, size, pose.get('look', 'sword')):
                    self.mesh(P @ R.T, N @ R.T, np.zeros((len(P), 2)), F, np.ones((1, 1, 3)), colour(c), (x, 0, z))

    def picture(self, cross=False):
        s, o = linear_to_srgb(self.image), self.over
        s = s.reshape(self.h // o, o, self.w // o, o, 3).mean((1, 3))
        if cross:
            y, x = s.shape[0] // 2, s.shape[1] // 2
            s[y - 6:y + 7, x] = s[y, x - 6:x + 7] = (1, 1, 0.2)
        return Image.fromarray((s * 255 + 0.5).astype(np.uint8))


def _weapon(hilt, tip, size, look):
    """A stand-in for the Weapon: a round grip, and a flat blade past the hands of a sword."""
    a = _unit(tip - hilt)
    u = _unit(np.cross(a, [0.3, 0.2, 1.0]))
    v = np.cross(a, u)

    def rod(p, q, ru, rv, n=8):
        t = np.arange(n) * 2 * np.pi / n
        d = u * np.cos(t)[:, None] * ru + v * np.sin(t)[:, None] * rv
        nn = u * np.cos(t)[:, None] + v * np.sin(t)[:, None]
        i, k = np.arange(n), (np.arange(n) + 1) % n
        return np.concatenate([p + d, q + d]), np.concatenate([nn, nn]), np.concatenate([np.stack([i, k, k + n], 1), np.stack([i, k + n, i + n], 1)])

    if look in ('sword', 'dagger', 'shield', 'swords'):
        mid = hilt + (tip - hilt) * 0.22
        return [(*rod(hilt, mid, 0.014 * size, 0.014 * size), 0x4a3322), (*rod(mid, tip, 0.024 * size, 0.006 * size), 0xc8ccd2)]
    return [(*rod(hilt, tip, 0.016 * size, 0.016 * size), 0x6b4a2e)]
