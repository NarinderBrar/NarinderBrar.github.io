"""Convert "Studio apartment (vray baked textures included)" (glTF) into a compact web asset for the
hero's BIM stage.

Model: "Studio apartment (vray baked textures included)" by zamorev4d, CC BY 4.0
https://sketchfab.com/3d-models/studio-apartment-vray-baked-textures-included-cae2d96ede1d4112b1fd391099a43f77

Outputs (site/models/apartment/):
  mesh.json   chunk table (one chunk per material) + bounds
  mesh.bin    per chunk: int16 positions (quantised to bounds), float32 uvs (tiling materials need the precision), indices
  points.bin  uint32 count, then int16 xyz[count*3] (same bounds), uint8 rgb[count*3]  -> particle targets
  tex/*.jpg   baked textures, max 2048 px

usage: python3 site/tools/make_apartment.py [folder with scene.gltf, default hero_models/…] [points]
"""
import json, math, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image

# source models live in hero_models/ at the repo root (not served by the site)
src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / 'hero_models' / 'studio_apartment_vray_baked_textures_included'
NPTS = int(sys.argv[2]) if len(sys.argv) > 2 else 64000
out = Path(__file__).resolve().parents[1] / 'models' / 'apartment'
(out / 'tex').mkdir(parents=True, exist_ok=True)
TEX_MAX = 2048

g = json.loads((src / 'scene.gltf').read_text())
buf = (src / g['buffers'][0]['uri']).read_bytes()
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def acc(i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']]); n = NC[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', 0) or dt.itemsize * n
    raw = np.frombuffer(buf, np.uint8, stride * (a['count'] - 1) + dt.itemsize * n, off)
    arr = np.lib.stride_tricks.as_strided(raw, (a['count'], dt.itemsize * n), (stride, 1)).copy().view(dt).reshape(a['count'], n)
    return arr.astype(np.float64) if dt != np.uint32 and dt != np.uint16 or a['type'] != 'SCALAR' else arr.reshape(-1).astype(np.uint32)

def local(node):
    if 'matrix' in node: return np.array(node['matrix']).reshape(4, 4).T
    M = np.eye(4)
    if 'scale' in node: M = np.diag([*node['scale'], 1]) @ M
    if 'rotation' in node:
        x, y, z, w = node['rotation']
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        R4 = np.eye(4); R4[:3, :3] = R; M = R4 @ M
    if 'translation' in node: T = np.eye(4); T[:3, 3] = node['translation']; M = T @ M
    return M

# flatten the scene: material -> list of (positions, uvs, indices)
chunks = {}
def walk(ni, parent):
    node = g['nodes'][ni]; W = parent @ local(node)
    if 'mesh' in node:
        for p in g['meshes'][node['mesh']]['primitives']:
            pos = acc(p['attributes']['POSITION'])
            pos = (np.c_[pos, np.ones(len(pos))] @ W.T)[:, :3]
            uv = acc(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else np.zeros((len(pos), 2))
            idx = acc(p['indices']) if 'indices' in p else np.arange(len(pos), dtype=np.uint32)
            if np.linalg.det(W[:3, :3]) < 0: idx = idx.reshape(-1, 3)[:, ::-1].reshape(-1)
            chunks.setdefault(p.get('material', -1), []).append((pos, uv, idx))
    for c in node.get('children', []): walk(c, W)
for root in g['scenes'][g.get('scene', 0)]['nodes']: walk(root, np.eye(4))

# bounds: centre on the floor plan, floor at y = 0
allp = np.concatenate([p for L in chunks.values() for p, _, _ in L])
lo, hi = allp.min(0), allp.max(0)
print('raw bounds (m):', lo.round(2), hi.round(2), 'size', (hi - lo).round(2))
shift = np.array([-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2])
lo, hi = lo + shift, hi + shift

def texinfo(mi):
    if mi < 0: return None, [0.7, 0.7, 0.7, 1], 'OPAQUE'
    m = g['materials'][mi]; pb = m.get('pbrMetallicRoughness', {})
    t = pb.get('baseColorTexture') or m.get('emissiveTexture')
    col = pb.get('baseColorFactor', [1, 1, 1, 1])
    if t is None and 'emissiveFactor' in m and max(m['emissiveFactor']) > 0: col = [*m['emissiveFactor'], col[3]]
    return (g['textures'][t['index']]['source'] if t else None), col, m.get('alphaMode', 'OPAQUE')

def tex_path(img):
    return src / g['images'][img]['uri']

# textures -> resized jpg (keep pixels for colour sampling)
tex_cache = {}
def load_tex(img):
    if img in tex_cache: return tex_cache[img]
    im = Image.open(tex_path(img)).convert('RGB')
    if max(im.size) > TEX_MAX:
        s = TEX_MAX / max(im.size); im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    name = f'{img:02d}.jpg'
    im.save(out / 'tex' / name, quality=86, optimize=True, progressive=True)
    tex_cache[img] = (name, np.asarray(im).astype(np.float64) / 255)
    return tex_cache[img]

table, body, off = [], bytearray(), 0
samples = []  # (tri positions, tri uvs, colour source) for point sampling
for mi, parts in chunks.items():
    img, col, alpha = texinfo(mi)
    P = np.concatenate([p for p, _, _ in parts]) + shift
    U = np.concatenate([u for _, u, _ in parts])
    I, base = [], 0
    for p, _, ix in parts: I.append(ix + base); base += len(p)
    I = np.concatenate(I).astype(np.uint32)
    q = np.round((P - lo) / (hi - lo) * 65535 - 32768).astype(np.int16)
    uq = U.astype(np.float32)
    big = len(P) > 65535
    ib = I.astype(np.uint32 if big else np.uint16).tobytes()
    entry = {'name': g['materials'][mi]['name'] if mi >= 0 else 'default', 'verts': len(P), 'index': len(I), 'i32': big,
             'color': [round(c, 4) for c in col[:3]], 'opacity': round(col[3], 3), 'blend': alpha == 'BLEND',
             'offset': off}
    tname = None
    if img is not None:
        tname, pix = load_tex(img); entry['tex'] = tname
    for b in (q.tobytes(), uq.tobytes(), ib):
        body += b; off += len(b)
        pad = (-off) % 4; body += b'\0' * pad; off += pad
    table.append(entry)
    if alpha != 'BLEND':
        samples.append((P[I.reshape(-1, 3)], U[I.reshape(-1, 3)], tex_cache[img][1] if img is not None else None, np.array(col[:3])))

(out / 'mesh.bin').write_bytes(bytes(body))
(out / 'mesh.json').write_text(json.dumps({'min': lo.round(5).tolist(), 'max': hi.round(5).tolist(), 'chunks': table}, indent=1))

# surface samples coloured from the baked textures
areas = [np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1) / 2 for T, _, _, _ in samples]
tot = sum(a.sum() for a in areas)
rng = np.random.default_rng(3)
pts, cols = [], []
for (T, UV, pix, c), A in zip(samples, areas):
    n = int(round(NPTS * A.sum() / tot))
    if n == 0: continue
    k = rng.choice(len(T), n, p=A / A.sum())
    r1, r2 = rng.random(n), rng.random(n); s = np.sqrt(r1)
    w = np.stack([1 - s, s * (1 - r2), s * r2], 1)
    pts.append((T[k] * w[:, :, None]).sum(1))
    if pix is None: cols.append(np.tile(c, (n, 1)))
    else:
        uv = (UV[k] * w[:, :, None]).sum(1) % 1.0
        h, wd = pix.shape[:2]
        cols.append(pix[(uv[:, 1] * (h - 1)).astype(int), (uv[:, 0] * (wd - 1)).astype(int)])
pts, cols = np.concatenate(pts), np.concatenate(cols)
perm = rng.permutation(len(pts)); pts, cols = pts[perm], cols[perm]
pq = np.round((pts - lo) / (hi - lo) * 65535 - 32768).astype(np.int16)
cq = np.clip(np.round(cols * 255), 0, 255).astype(np.uint8)
with open(out / 'points.bin', 'wb') as f:
    f.write(struct.pack('<I', len(pts))); f.write(pq.tobytes()); f.write(cq.tobytes())

size = lambda p: sum(x.stat().st_size for x in p.rglob('*') if x.is_file()) / 1e6
print(f'chunks {len(table)}, points {len(pts)}, bounds {lo.round(2)}..{hi.round(2)}, total {size(out):.2f} MB')
