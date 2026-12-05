"""Pack the hero's model assets for the web. Run after make_engine.py / make_apartment.py / make_scan.py.

- textures: site/models/*/tex/*.jpg -> .webp (colour q85, normal maps q90); mesh.json references updated
- Earth colour map: site/models/globe/earth.jpg -> earth.webp
- binaries: site/models/**/*.bin -> *.bin.gz (gzip -9). The site fetches the .gz files and unpacks them
  with the browser's DecompressionStream (site/js/gl/bin.js), so this works whatever the server compresses.

The source .jpg/.bin files are removed once packed, so the repository only carries the web versions.
Run from any directory: python3 site/tools/pack_models.py
"""
import gzip
import pathlib

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
MODELS = ROOT / 'site/models'


def to_webp(jpg: pathlib.Path) -> None:
    quality = 90 if jpg.stem.endswith('_n') else 85        # normal maps keep more detail
    out = jpg.with_suffix('.webp')
    Image.open(jpg).save(out, 'WEBP', quality=quality, method=6)
    print(f'{jpg.relative_to(ROOT)}: {jpg.stat().st_size // 1024} KB -> {out.name} {out.stat().st_size // 1024} KB')
    jpg.unlink()


for jpg in sorted(MODELS.glob('*/tex/*.jpg')) + sorted(MODELS.glob('globe/*.jpg')):
    to_webp(jpg)

for meta in sorted(MODELS.glob('*/mesh.json')):
    text = meta.read_text()
    packed = text.replace('.jpg"', '.webp"')
    if packed != text:
        meta.write_text(packed)
        print(f'{meta.relative_to(ROOT)}: texture references -> .webp')

for raw in sorted(MODELS.rglob('*.bin')):
    out = raw.with_name(raw.name + '.gz')
    out.write_bytes(gzip.compress(raw.read_bytes(), compresslevel=9, mtime=0))
    print(f'{raw.relative_to(ROOT)}: {raw.stat().st_size // 1024} KB -> {out.name} {out.stat().st_size // 1024} KB')
    raw.unlink()
