"""Convert "BMW-3 Car Demo" (glTF) into a coloured point cloud for the hero's LiDAR stage.

Model: "BMW-3 Car Demo" by Naveen Manja, CC BY 4.0
https://sketchfab.com/3d-models/bmw-3-car-demo-93fce305fc644254a20f01fda89abe97

Output (site/models/car/):
  points.bin  uint32 count, float32 min[3], float32 max[3],
              int16 xyz[count*3] (quantised to bounds), int8 normal[count*3], uint8 rgb[count*3]
  mesh.json   chunk table (one chunk per material: colour, roughness/metalness, opacity, texture) + bounds
  mesh.bin    per chunk: int16 positions, int8 normals (xyz + pad), uint16 uvs, uint16/uint32 indices
              (each block padded to 4 bytes). Simplified by vertex clustering (UV seams, hard edges kept).
  tex/*.jpg   base-colour textures (badges, interior)
  Units: the car stands on y = 0, centred in x/z, scaled so its length is 4 units.

usage: python3 site/tools/make_car.py [folder with scene.gltf, default hero_models/…] [points] [cell size]
"""
import json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image

# source models live in hero_models/ at the repo root (not served by the site)
src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2] / 'hero_models' / 'bmw-3_car_demo'
NPTS = int(sys.argv[2]) if len(sys.argv) > 2 else 80000
out = Path(__file__).resolve().parents[1] / 'models' / 'car'
out.mkdir(parents=True, exist_ok=True)
# surfaces a LiDAR mostly passes through or can barely see get fewer samples
WEIGHT = {'glass': 0.25, 'interior': 0.2, 'leather': 0.2, 'mirror': 0.25}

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
    return arr.reshape(-1).astype(np.int64) if a['type'] == 'SCALAR' else arr.astype(np.float64)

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

tex_cache = {}
def material(mi):
    if mi < 0: return None, np.array([0.6, 0.6, 0.6]), 1.0
    m = g['materials'][mi]; pb = m.get('pbrMetallicRoughness', {})
    col = np.array(pb.get('baseColorFactor', [1, 1, 1, 1])[:3])
    w = next((v for k, v in WEIGHT.items() if k in m['name'].lower()), 1.0)
    t = pb.get('baseColorTexture')
    if t is None: return None, col, w
    img = g['textures'][t['index']]['source']
    if img not in tex_cache:
        p = src / g['images'][img]['uri']
        tex_cache[img] = np.asarray(Image.open(p).convert('RGB').resize((512, 512))).astype(np.float64) / 255 if p.exists() else None
    return tex_cache[img], col, w

prims = []  # (tris, uvs, normals, pix, col, weight, material)
def walk(ni, parent):
    node = g['nodes'][ni]; W = parent @ local(node)
    if 'mesh' in node:
        N3 = np.linalg.inv(W[:3, :3]).T
        for p in g['meshes'][node['mesh']]['primitives']:
            pos = acc(p['attributes']['POSITION']); pos = (np.c_[pos, np.ones(len(pos))] @ W.T)[:, :3]
            nrm = acc(p['attributes']['NORMAL']) @ N3.T if 'NORMAL' in p['attributes'] else np.zeros_like(pos)
            uv = acc(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else np.zeros((len(pos), 2))
            idx = (acc(p['indices']) if 'indices' in p else np.arange(len(pos))).reshape(-1, 3)
            pix, col, w = material(p.get('material', -1))
            prims.append((pos[idx], uv[idx], nrm[idx], pix, col, w, p.get('material', -1)))
    for c in node.get('children', []): walk(c, W)
for r in g['scenes'][g.get('scene', 0)]['nodes']: walk(r, np.eye(4))

allP = np.concatenate([t.reshape(-1, 3) for t, *_ in prims])
lo, hi = allP.min(0), allP.max(0)
size = hi - lo
print('raw bounds', lo.round(3), hi.round(3), 'size', size.round(3))
# y is up; the longest horizontal axis is the car's length -> make it x
swap = size[2] > size[0]

areas = [np.linalg.norm(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]), axis=1) / 2 for T, *_ in prims]
wtot = sum(a.sum() * p[5] for a, p in zip(areas, prims))
rng = np.random.default_rng(11)
pts, nrms, cols = [], [], []
for (T, UV, NR, pix, col, w, _), A in zip(prims, areas):
    n = int(round(NPTS * A.sum() * w / wtot))
    if n == 0 or A.sum() == 0: continue
    sel = rng.choice(len(T), n, p=A / A.sum())
    r1, r2 = rng.random(n), rng.random(n); s = np.sqrt(r1)
    bw = np.stack([1 - s, s * (1 - r2), s * r2], 1)[:, :, None]
    pts.append((T[sel] * bw).sum(1))
    nv = (NR[sel] * bw).sum(1); nrms.append(nv / np.maximum(np.linalg.norm(nv, axis=1, keepdims=True), 1e-9))
    if pix is None: cols.append(np.tile(col, (n, 1)))
    else:
        uv = (UV[sel] * bw).sum(1) % 1.0
        cols.append(pix[(uv[:, 1] * 511).astype(int), (uv[:, 0] * 511).astype(int)] * col)
pts, nrms, cols = map(np.concatenate, (pts, nrms, cols))
perm = rng.permutation(len(pts)); pts, nrms, cols = pts[perm], nrms[perm], cols[perm]

# car units: rotate (not mirror) so the length runs along x, stand it on y = 0, centre x/z, length 4
def rot(P): return np.c_[P[:, 2], P[:, 1], -P[:, 0]] if swap else P
R = rot(allP)
c = (R.min(0) + R.max(0)) / 2
shift = np.array([c[0], R[:, 1].min(), c[2]])
k = 4.0 / np.ptp(R[:, 0])
to_car = lambda P: (rot(P) - shift) * k
pts = to_car(pts); nrms = rot(nrms)
lo_n, hi_n = pts.min(0), pts.max(0)
q = np.round((pts - lo_n) / (hi_n - lo_n) * 65535 - 32768).astype(np.int16)
with open(out / 'points.bin', 'wb') as f:
    f.write(struct.pack('<I6f', len(pts), *lo_n, *hi_n))
    f.write(q.tobytes())
    f.write(np.clip(np.round(nrms * 127), -127, 127).astype(np.int8).tobytes())
    f.write(np.clip(np.round(cols * 255), 0, 255).astype(np.uint8).tobytes())

# ------------------------------------------------------------------ solid mesh
H = float(sys.argv[3]) if len(sys.argv) > 3 else 0.03     # cluster cell (car units; the car is 4 long)
(out / 'tex').mkdir(exist_ok=True)
def cluster(P, U, N, h, textured):
    N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    # UV seams only matter where there is a texture; flat-colour materials collapse much further without them
    key = np.c_[np.floor(P / h), np.floor(U * 96) if textured else np.zeros((len(P), 2)), np.round(N * 1.4)].astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.reshape(-1)
    m = inv.max() + 1; cnt = np.bincount(inv, minlength=m)[:, None]
    avg = lambda A: np.stack([np.bincount(inv, A[:, j], m) for j in range(A.shape[1])], 1) / cnt
    VP, VU, VN = avg(P), avg(U), avg(N)
    VN /= np.maximum(np.linalg.norm(VN, axis=1, keepdims=True), 1e-9)
    F = inv.reshape(-1, 3)
    F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
    return VP, VU, VN, np.unique(F, axis=0)

by_mat = {}
for T, UV, NR, *_, mi in prims: by_mat.setdefault(mi, []).append((T, UV, NR))
table, body, off, tris = [], bytearray(), 0, 0
def put(b):
    global off, body
    body += b; off += len(b); pad = (-off) % 4; body += b'\0' * pad; off += pad
saved = {}
for mi, L in by_mat.items():
    m = g['materials'][mi] if mi >= 0 else {'name': 'default'}; pb = m.get('pbrMetallicRoughness', {})
    P = to_car(np.concatenate([t.reshape(-1, 3) for t, _, _ in L]))
    U = np.concatenate([u.reshape(-1, 2) for _, u, _ in L]) % 1.0
    N = rot(np.concatenate([n.reshape(-1, 3) for _, _, n in L]))
    h = H * (1.6 if any(w in m['name'] for w in ('gum', 'leather', 'interior')) else 1.0)   # tyres / cabin: coarser
    VP, VU, VN, F = cluster(P, U, N, h, 'baseColorTexture' in pb)
    if len(F) == 0: continue
    col = pb.get('baseColorFactor', [1, 1, 1, 1])
    e = {'name': m['name'], 'verts': len(VP), 'index': F.size, 'offset': off, 'i32': len(VP) > 65535,
         'color': [round(x, 4) for x in col[:3]], 'opacity': round(col[3], 3), 'blend': m.get('alphaMode') == 'BLEND',
         'roughness': round(pb.get('roughnessFactor', 1), 3), 'metalness': round(pb.get('metallicFactor', 1), 3)}
    t = pb.get('baseColorTexture')
    if t is not None:
        img = g['textures'][t['index']]['source']
        if img not in saved:
            im = Image.open(src / g['images'][img]['uri']).convert('RGB')
            if max(im.size) > 1024: im.thumbnail((1024, 1024), Image.LANCZOS)
            saved[img] = f'{img:02d}.jpg'; im.save(out / 'tex' / saved[img], quality=85, optimize=True)
        e['map'] = saved[img]
    put(np.round((VP - lo_n) / (hi_n - lo_n) * 65535 - 32768).astype(np.int16).tobytes())
    put(np.c_[np.clip(np.round(VN * 127), -127, 127), np.zeros(len(VN))].astype(np.int8).tobytes())
    put(np.round(np.clip(VU, 0, 1) * 65535).astype(np.uint16).tobytes())
    put(F.astype(np.uint32 if e['i32'] else np.uint16).tobytes())
    table.append(e); tris += len(F)
(out / 'mesh.bin').write_bytes(bytes(body))
(out / 'mesh.json').write_text(json.dumps({'min': lo_n.round(5).tolist(), 'max': hi_n.round(5).tolist(), 'chunks': table}, indent=1))
src_tris = sum(len(t) for t, *_ in prims)
print(f'mesh: {src_tris} -> {tris} tris, {(out / "mesh.bin").stat().st_size / 1e6:.2f} MB')
(out / 'LICENSE.txt').write_text((src / 'license.txt').read_text())
print(f'points {len(pts)}, bounds {lo_n.round(2)}..{hi_n.round(2)}, {(out / "points.bin").stat().st_size / 1e6:.2f} MB')
