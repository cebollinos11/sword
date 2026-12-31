"""
Draws a saved Body as one sheet to judge it by: preview_body.py's poses, two close-ups of the face, and yellow from both sides.

    python review.py <name> --out <folder> [--size 1.1] [--weapon Halberd]

Writes <folder>/review.png, and the full-size final.png and zoom.png it is made of.
"""
import math
import os
import subprocess
import sys

from PIL import Image

ART = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../../art'))
sys.path.insert(0, ART)
import body_view as bv

args = sys.argv[1:]
if not args or args[0].startswith('-') or '--out' not in args:
    sys.exit(__doc__)
name, i = args[0], args.index('--out')
out, extra = args[i + 1], args[1:i] + args[i + 2:]
os.makedirs(out, exist_ok=True)
at = lambda file: os.path.join(out, file)

preview = [sys.executable, os.path.join(ART, 'preview_body.py'), name, '--shipped']
runs = [subprocess.Popen(preview + extra + ['--out', at('final.png')]), subprocess.Popen(preview + ['--zoom', '--out', at('zoom.png')])]
if any([r.wait() for r in runs]):
    sys.exit('the preview failed')

yellow = Image.new('RGB', (600, 380))
body = bv.Glb(os.path.join(ART, '../public/models', name + '.glb'))
for k, yaw in enumerate((20, 200)):
    a = math.radians(yaw)
    view = bv.View((300, 380), (9 * math.sin(a), 2.2, 9 * math.cos(a)), (0, 0.95, 0), height=2.3)
    view.body(body, 'idle Longsword', 0xe0b020, 1)
    yellow.paste(view.picture(), (300 * k, 0))

sheet = Image.new('RGB', (2430, 910))
sheet.paste(Image.open(at('final.png')).convert('RGB').resize((1530, 900)), (0, 0))
sheet.paste(Image.open(at('zoom.png')).convert('RGB').crop((1240, 0, 2480, 720)).resize((900, 522)), (1530, 0))
sheet.paste(yellow, (1530, 525))
sheet.save(at('review.png'))
print(at('review.png'))
