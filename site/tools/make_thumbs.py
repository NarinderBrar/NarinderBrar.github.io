"""Generate 512x320 card thumbnails for every project with an `img` in site/js/data.js.
Run from the repo root:  python3 site/tools/make_thumbs.py"""
import re, pathlib
from PIL import Image, ImageOps

root = pathlib.Path(__file__).resolve().parents[2]
src = (root / 'site/js/data.js').read_text()
out = root / 'site/img/thumbs'
out.mkdir(parents=True, exist_ok=True)
pairs = re.findall(r"id: '([^']+)'(?:(?!\bid: ').)*?img: '([^']+)'", src, re.S)
# per-project source crops (left, top, right, bottom in px) where the centre crop would cut UI in half
CROP = {'terrasplat': (330, 0, 1600, 830),      # map only, without the app's side panel
        'auto-rig': (0, 0, 978, 611)}            # keep the rig's head and control board
for pid, img in pairs:
    im = Image.open(root / img).convert('RGB')
    if pid in CROP: im = im.crop(CROP[pid])
    ImageOps.fit(im, (512, 320), Image.LANCZOS, centering=(0.5, 0.4)).save(out / f'{pid}.jpg', quality=82, optimize=True, progressive=True)
    print('thumb', pid)
