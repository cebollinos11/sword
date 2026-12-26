"""
One contact sheet of a painted Body model, to judge it by eye: standing from every side, its head, a deep stride, arms up, across and down,
in red and in blue, from the player's own camera (with the crosshair), and in solid black at fighting distance beside a standard Fighter.

    python art/preview_body.py goblin [--fast] [--size 0.7] [--weapon "Arming Sword"] [--out sheet.png] [--shipped] [--zoom]

It builds art/build_<name>.py into a scratch folder first (`--fast`: without ambient occlusion; `--shipped`: draws
public/models/<name>.glb as it is). `--size` draws it at a Troop's Size. `--zoom`: four big close pictures instead of the sheet.
`--view "pose,yaw,height metres,look-at metres"`: just that one picture, big (poses: art/poses.json).

    python art/preview_body.py --lineup wizard goblin:0.7 templar [--black] [--out lineup.png]

draws several models side by side, in colour over solid black.
"""
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from body_view import BLUE, NEUTRAL, RED, REPO, POSES, Glb, View  # noqa: E402
import math  # noqa: E402

args = sys.argv[1:]


def option(name, default=None):
    return args[args.index(name) + 1] if name in args else default


MAX_HEIGHT = 1.84  # the old Templar's, in the rest pose: every character's ceiling, headgear included
MODELS = os.path.join(REPO, 'public', 'models')
SCRATCH = os.path.join(tempfile.gettempdir(), 'body_preview')


def around(yaw, pitch=8):
    """A far eye round the body: 0 in front, 90 on its left, 180 behind."""
    a, b = math.radians(yaw), math.radians(pitch)
    return 9 * math.sin(a) * math.cos(b), 9 * math.sin(b), 9 * math.cos(a) * math.cos(b)


def shot(glb, pose, yaw, size, height, team, at=0.95, res=(340, 400), pitch=8, black=False, others=()):
    e = around(yaw, pitch)
    v = View(res, (e[0], e[1] + at, e[2]), (0, at, 0), height=height, black=black)
    v.body(glb, pose, team, size)
    for other, x, s in others:
        a = math.radians(yaw)
        v.body(other, 'idle Longsword', NEUTRAL, s, x=x * math.cos(a), z=-x * math.sin(a))
    return v.picture()


def player_view(glb, size, res=(340, 400)):
    """What the player sees of their own Fighter: data/camera.json's follow camera, in proportion to its height."""
    s = size
    v = View(res, (0, 2.45 * s, -1.85 * s), (0, 1.35 * s, 2.45 * s), fov=60)
    v.body(glb, 'idle Longsword', RED, size)
    return v.picture(cross=True)


def head_shot(glb, yaw, size, res=(340, 400), team=RED, pose='rest', height=0.62, at=1.70):
    e = around(yaw, 3)
    v = View(res, (e[0], e[1] + at * size, e[2]), (0, at * size, 0), height=height * size)
    v.body(glb, pose, team, size, weapon=False)
    return v.picture()


def label(im, text):
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 8 + 6.4 * len(text), 15), fill=(20, 20, 24))
    d.text((4, 2), text, fill=(235, 235, 235))
    return im


def grid(pictures, columns):
    w, h = pictures[0].size
    out = Image.new('RGB', (w * columns, h * -(-len(pictures) // columns)))
    for i, p in enumerate(pictures):
        out.paste(p, ((i % columns) * w, i // columns * h))
    return out


def build(name, fast):
    os.makedirs(SCRATCH, exist_ok=True)
    cmd = [sys.executable, os.path.join(REPO, 'art', f'build_{name}.py'), '--out', SCRATCH] + (['--no-ao'] if fast else [])
    run = subprocess.run(cmd, capture_output=True, text=True)
    lines = [x for x in run.stdout.splitlines() if x.startswith('{')]
    if run.returncode or not lines:
        sys.exit(f'{run.stdout[-1500:]}\n{run.stderr[-3000:]}')
    print(lines[-1])
    return os.path.join(SCRATCH, f'{name}.glb')


def check(glb, path):
    """The contract a machine can check."""
    team = [m for m in glb.materials if m.endswith('_Skirt')]
    faults = []
    if len(set(team)) != 1:
        faults.append(f'needs exactly one *_Skirt material, has {team}')
    if len(glb.names) != 15:
        faults.append(f'{len(glb.names)} bones in its skin, not 15')
    low, high = (500, 1300) if max(len(p['image']) for p in glb.parts) <= 256 else (3500, 6500)
    if not low <= glb.triangles <= high:
        faults.append(f'outside the budget of {low} to {high} triangles')
    top = max(p['P'][:, 1].max() for p in glb.parts)
    if top > MAX_HEIGHT + 0.004:
        faults.append(f'too tall: nothing may rise above {MAX_HEIGHT} m, hats and all')
    if os.path.getsize(path) > 1.7e6:
        faults.append('over 1.7 MB')
    print(f'{glb.triangles} triangles, {top:.3f} m tall, {os.path.getsize(path) / 1e6:.2f} MB;', '; '.join(faults) or 'contract ok')


def sheet(name):
    size = float(option('--size', 1))
    path = os.path.join(MODELS, f'{name}.glb') if '--shipped' in args else build(name, '--fast' in args)
    glb = Glb(path)
    check(glb, path)
    idle = f'idle {option("--weapon", "Longsword")}'
    out = option('--out', os.path.join(SCRATCH, f'{name}.png'))
    s = size
    if '--view' in args:
        pose, yaw, height, at = option('--view').split(',')
        im = shot(glb, pose, float(yaw), s, float(height), RED, float(at), (900, 1000))
    elif '--zoom' in args:
        r = (620, 720)
        im = grid([shot(glb, idle, 25, s, 2.2 * s, RED, 0.98 * s, r), shot(glb, idle, 205, s, 2.2 * s, BLUE, 0.98 * s, r), head_shot(glb, 0, s, r, RED, 'rest', 0.55),
                   head_shot(glb, 40, s, r, BLUE, 'rest', 0.55)], 4)
    else:
        h, at = 2.35 * s, 1.0 * s
        standard = Glb(os.path.join(MODELS, 'wizard.glb'))
        pics = [
            ('front', shot(glb, idle, 0, s, h, RED, at)), ('3/4', shot(glb, idle, 35, s, h, RED, at)), ('side', shot(glb, idle, 90, s, h, BLUE, at)),
            ('back', shot(glb, idle, 180, s, h, BLUE, at)), ('back 3/4', shot(glb, idle, 215, s, h, RED, at)), ('head', head_shot(glb, 12, s)),
            ('stride, left leg', shot(glb, 'stride L', 60, s, h, BLUE, at)), ('stride, right leg, behind', shot(glb, 'stride R', 160, s, h, RED, at)),
            ('strafe', shot(glb, 'strafe', 10, s, h, RED, at)), ('arms up', shot(glb, 'windup Overhead', 20, s, h * 1.12, BLUE, at * 1.1)),
            ('arms up, behind', shot(glb, 'windup Overhead', 200, s, h * 1.12, RED, at * 1.1)), ('across', shot(glb, 'windup Left', 0, s, h, BLUE, at)),
            ('T-pose', shot(glb, 'rest', 0, s, h, RED, at)), ('crouch', shot(glb, 'crouch', 40, s, h, BLUE, at * 0.8)), ("the player's view", player_view(glb, s)),
            ('silhouette, front', shot(glb, idle, 0, s, 3.6, RED, 1.1, black=True)), ('silhouette, 3/4', shot(glb, 'stride L', 40, s, 3.6, RED, 1.1, black=True)),
            (f'size {size:g} beside the Wizard at 1' if s != 1 else 'head, side', shot(glb, idle, 20, s, 2.6, RED, 1.1, others=[(standard, 0.95, 1.0)]) if s != 1 else head_shot(glb, 90, s)),
        ]
        im = grid([label(p, t) for t, p in pics], 6)
    im.save(out)
    print(out)


def lineup():
    i = args.index('--lineup') + 1
    picks = []
    while i < len(args) and not args[i].startswith('--'):
        n, _, s = args[i].partition(':')
        picks.append((n, float(s or 1)))
        i += 1
    cell, rows = (230, 360), []
    per = int(option('--per', 10))
    for k in range(0, len(picks), per):
        some = picks[k:k + per]
        for black in ((True,) if '--black' in args else (False, True)):
            v = View((cell[0] * len(some), cell[1]), (0, 1.9, 9), (0, 1.08, 0), height=2.55, black=black)
            step = 2.55 * cell[0] / cell[1]
            for j, (n, s) in enumerate(some):
                path = os.path.join(SCRATCH, f'{n}.glb') if '--scratch' in args and os.path.exists(os.path.join(SCRATCH, f'{n}.glb')) else os.path.join(MODELS, f'{n}.glb')
                v.body(Glb(path), 'idle Longsword', (RED, BLUE)[(k + j) % 2], s, yaw=-22, x=(j - (len(some) - 1) / 2) * step)
            im = v.picture()
            if not black:
                for j, (n, s) in enumerate(some):
                    ImageDraw.Draw(im).text((j * cell[0] + 8, cell[1] - 16), n + (f' x{s:g}' if s != 1 else ''), fill=(240, 240, 240))
            rows.append(im)
    w = max(r.size[0] for r in rows)
    out = Image.new('RGB', (w, sum(r.size[1] for r in rows)))
    y = 0
    for r in rows:
        out.paste(r, (0, y))
        y += r.size[1]
    path = option('--out', os.path.join(SCRATCH, 'lineup.png'))
    out.save(path)
    print(path)


if '--lineup' in args:
    lineup()
elif args and not args[0].startswith('--'):
    sheet(args[0])
else:
    sys.exit(__doc__)
