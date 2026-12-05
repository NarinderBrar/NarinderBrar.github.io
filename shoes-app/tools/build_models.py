"""Build web-ready shoe models from the raw Sketchfab downloads.

For every shoe in SHOES this:
  * copies scene.gltf / scene.bin into shoes-app/models/<id>/
  * downsizes textures to TEX_SIZE JPEGs (raw downloads are 4K PNGs, ~70 MB total)
  * converts KHR_materials_pbrSpecularGlossiness (dropped by three.js) to metal/rough
  * generates zones.png (RGB = zones 1-3) + zones4.png (zone 4), one channel per
    recolourable zone, derived from
    hue/saturation/value rules on the base colour texture (the models are a single
    mesh + single material, so colour regions only exist in the texture)
  * writes zones.json with each zone's reference luminance, used by the shader to keep
    the original shading detail when a zone is recoloured

usage (from the repo root): python3 -I shoes-app/tools/build_models.py [--preview DIR]
"""
import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

APP = Path(__file__).resolve().parents[1]
OUT = APP / 'models'
TEX_SIZE = 2048
MASK_SIZE = 1024

# Zone rules: each zone is a list of alternative ranges; a range is a dict of
# h (degrees, may wrap e.g. (330, 30)), s and v (0..1). Membership is soft.
SHOES = {
    'runner': {
        'src': 'shoes-A',
        'dropNodes': ['rb1.000'],  # source is a pair; keep one shoe
        'zones': [
            ('Upper', [{'h': (335, 30), 's': (0.35, 1), 'v': (0.25, 1)}]),
            ('Overlay', [{'h': (60, 180), 's': (0.2, 1), 'v': (0.08, 1)}]),
            ('Sole', [{'s': (0, 0.14), 'v': (0.62, 1)}]),
            ('Base', [{'s': (0, 0.3), 'v': (0, 0.2)}]),
        ],
    },
    'pegasus': {
        'src': 'shoes-B',
        'zones': [
            ('Knit', [{'s': (0, 0.12), 'v': (0.22, 0.62)}]),
            ('Midsole', [{'s': (0, 0.1), 'v': (0.72, 1)}]),
            ('Outsole', [{'h': (5, 45), 's': (0.18, 1), 'v': (0.2, 1)}]),
            ('Trim', [{'s': (0, 0.15), 'v': (0, 0.2)}]),
        ],
    },
    'boot': {
        'src': 'shoes-C',
        'roughnessFactor': 1.0,  # source sets 0.0, which zeroes out its roughness texture
        'zones': [
            ('Leather', [{'h': (5, 45), 's': (0.25, 1), 'v': (0.42, 1)}]),
            ('Sole', [{'s': (0, 0.22), 'v': (0, 1)}]),
            ('Suede', [{'h': (5, 45), 's': (0.45, 1), 'v': (0, 0.42)}]),
        ],
    },
    'court': {
        'src': 'shoes-D',
        'zones': [
            ('Panels', [{'s': (0, 0.12), 'v': (0.38, 0.72)}]),
            ('Navy', [{'h': (195, 250), 's': (0.2, 1), 'v': (0.06, 0.45)}]),
            ('Leather', [{'h': (5, 40), 's': (0.3, 1), 'v': (0.22, 1)}]),
            ('Sole', [{'s': (0, 0.2), 'v': (0.74, 1)}]),
        ],
    },
}

SOFT = {'h': 8.0, 's': 0.05, 'v': 0.05}  # feather width of each range edge


def soft_range(x, lo, hi, w):
    return np.clip((x - lo) / w + 0.5, 0, 1) * np.clip((hi - x) / w + 0.5, 0, 1)


def soft_hue(h, lo, hi, w):
    if lo <= hi:
        return soft_range(h, lo, hi, w)
    return np.maximum(soft_range(h, lo, 360 + w, w), soft_range(h, -w, hi, w))


def rgb_to_hsv(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    nz = d > 1e-6
    rm = nz & (mx == r)
    gm = nz & (mx == g) & ~rm
    bm = nz & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    return h * 60, s, mx


def srgb_to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def build_mask(base_img, zones):
    rgb = np.asarray(base_img.convert('RGB').resize((MASK_SIZE, MASK_SIZE), Image.LANCZOS),
                     dtype=np.float32) / 255
    h, s, v = rgb_to_hsv(rgb)
    lin = srgb_to_linear(rgb)
    lum = lin @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    chans, stats = [], []
    claimed = np.zeros_like(v)
    for name, ranges in zones:
        m = np.zeros_like(v)
        for r in ranges:
            t = np.ones_like(v)
            if 'h' in r:
                t *= soft_hue(h, *r['h'], SOFT['h'])
            if 's' in r:
                t *= soft_range(s, *r['s'], SOFT['s'])
            if 'v' in r:
                t *= soft_range(v, *r['v'], SOFT['v'])
            m = np.maximum(m, t)
        m = np.minimum(m, 1 - claimed)  # earlier zones win overlaps
        claimed += m
        img = Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
        m = np.asarray(img, dtype=np.float32) / 255
        chans.append(m)
        w = m.sum()
        ref = float((lum * m).sum() / w) if w > 0 else 0.5
        mean = (lin * m[..., None]).sum((0, 1)) / max(w, 1e-6)
        stats.append({'name': name, 'refLum': round(ref, 4), 'coverage': round(float(m.mean()), 4),
                      'meanLinear': [round(float(c), 4) for c in mean]})
    while len(chans) < 4:
        chans.append(np.zeros_like(v))
    return np.stack(chans, -1), stats, rgb


def save_jpeg(img, path, quality=85):
    img.convert('RGB').resize((TEX_SIZE, TEX_SIZE), Image.LANCZOS).save(path, quality=quality, optimize=True)


def build(shoe_id, cfg, preview_dir=None):
    src = APP / cfg['src']
    dst = OUT / shoe_id
    if dst.exists():
        shutil.rmtree(dst)
    (dst / 'textures').mkdir(parents=True)
    g = json.loads((src / 'scene.gltf').read_text())
    shutil.copy(src / 'scene.bin', dst / 'scene.bin')
    shutil.copy(src / 'license.txt', dst / 'license.txt')

    mat = g['materials'][0]
    sg = mat.get('extensions', {}).pop('KHR_materials_pbrSpecularGlossiness', None)
    if sg:
        # diffuse -> baseColor; glossiness (alpha of specGloss) -> roughness = 1 - gloss
        diffuse = Image.open(src / g['images'][sg['diffuseTexture']['index']]['uri'])
        spec = Image.open(src / g['images'][sg['specularGlossinessTexture']['index']]['uri']).convert('LA')
        gloss = np.asarray(spec.getchannel('A'), dtype=np.float32) / 255 * sg.get('glossinessFactor', 1)
        rough = ((1 - gloss) * 255).astype(np.uint8)
        orm = np.stack([np.full_like(rough, 255), rough, np.zeros_like(rough)], -1)
        save_jpeg(diffuse, dst / 'textures/baseColor.jpg')
        save_jpeg(Image.fromarray(orm), dst / 'textures/metallicRoughness.jpg', 90)
        g['images'] = [{'uri': 'textures/baseColor.jpg'}, {'uri': 'textures/metallicRoughness.jpg'}]
        g['textures'] = [{'source': 0}, {'source': 1}]
        g.pop('samplers', None)
        mat['pbrMetallicRoughness'] = {'baseColorTexture': {'index': 0}, 'metallicFactor': 1.0,
                                       'roughnessFactor': 1.0, 'metallicRoughnessTexture': {'index': 1}}
        if not mat['extensions']:
            mat.pop('extensions')
        g['extensionsUsed'] = [e for e in g.get('extensionsUsed', []) if e != 'KHR_materials_pbrSpecularGlossiness']
        g['extensionsRequired'] = [e for e in g.get('extensionsRequired', []) if e != 'KHR_materials_pbrSpecularGlossiness']
        for k in ('extensionsUsed', 'extensionsRequired'):
            if not g[k]:
                g.pop(k)
        base_img = diffuse
    else:
        base_idx = g['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
        base_img = None
        for i, im in enumerate(g['images']):
            name = Path(im['uri']).stem.split('_')[-1]  # baseColor / normal / metallicRoughness
            src_img = Image.open(src / im['uri'])
            save_jpeg(src_img, dst / f'textures/{name}.jpg', 90 if name == 'normal' else 85)
            im['uri'] = f'textures/{name}.jpg'
            im.pop('mimeType', None)
            if i == base_idx:
                base_img = src_img

    # unlink unwanted nodes from the scene graph (GLTFLoader ignores unreferenced nodes)
    drop = {i for i, n in enumerate(g['nodes']) if n.get('name') in cfg.get('dropNodes', [])}
    for n in g['nodes']:
        if 'children' in n:
            n['children'] = [c for c in n['children'] if c not in drop]

    if 'roughnessFactor' in cfg:
        mat.setdefault('pbrMetallicRoughness', {})['roughnessFactor'] = cfg['roughnessFactor']

    (dst / 'scene.gltf').write_text(json.dumps(g, separators=(',', ':')))

    m, stats, rgb = build_mask(base_img, cfg['zones'])
    # Two files, not one RGBA: browsers may premultiply alpha and wipe RGB where alpha = 0.
    m8 = (m * 255).astype(np.uint8)
    Image.fromarray(m8[..., :3], 'RGB').save(dst / 'zones.png', optimize=True)
    Image.fromarray(m8[..., 3], 'L').save(dst / 'zones4.png', optimize=True)
    (dst / 'zones.json').write_text(json.dumps({'zones': stats}, indent=2))
    print(shoe_id, [(z['name'], z['coverage'], z['refLum']) for z in stats])

    if preview_dir:
        panels = [rgb]
        for i in range(len(stats)):
            panels.append(rgb * m[..., i:i + 1] + 0.12 * (1 - m[..., i:i + 1]))
        prev = Image.fromarray((np.concatenate(panels, 1) * 255).astype(np.uint8))
        prev.resize((prev.width // 4, prev.height // 4)).save(Path(preview_dir) / f'zones_{shoe_id}.jpg')


if __name__ == '__main__':
    preview = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
    for sid, cfg in SHOES.items():
        build(sid, cfg, preview)
